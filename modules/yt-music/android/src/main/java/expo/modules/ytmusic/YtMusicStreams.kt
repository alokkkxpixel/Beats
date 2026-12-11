package expo.modules.ytmusic

import android.util.Log
import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.InnerTubeLogLevel
import com.metrolist.innertubex.InnerTubeLogger
import com.metrolist.innertubex.cipher.PlayerConfigRepository
import com.metrolist.innertubex.cipher.RemotePlayerConfigStore
import com.metrolist.innertubex.cipher.YouTubeCipherService
import com.metrolist.innertubex.extraction.AudioQuality
import com.metrolist.innertubex.extraction.ContentHints
import com.metrolist.innertubex.extraction.InnerTubeExtractor
import com.metrolist.innertubex.extraction.PoTokenResult
import com.metrolist.innertubex.extraction.TokenProvider
import com.metrolist.innertubex.extraction.TokenProviderCapabilities
import com.metrolist.innertubex.extraction.YtConfigParserImpl
import com.metrolist.innertubex.extraction.generateClientPlaybackNonce
import com.metrolist.innertubex.models.YouTubeLocale
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.io.File

/**
 * Turns a video id into a URL ExoPlayer / Nitro can actually fetch.
 *
 * YouTube rarely hands out a plain URL: `player` answers with ciphered formats
 * and `n`-throttled links, and the right client to ask changes as Google
 * tightens things. InnerTubeX owns that problem — the same library BitChord
 * uses — including its live client catalogue, cipher tiers and PoTokens.
 *
 * The resolver deliberately does not use NewPipe as a second engine. BitChord
 * does, as a failsafe; for Beats the proxy's retry plus InnerTubeX's own
 * client fallback is enough, and NewPipe adds a large, separately-versioned
 * dependency to every build.
 */
class YtMusicStreams(
    filesDir: File,
    private val store: YtMusicSessionStore,
    private val visitorDataProvider: () -> String,
) {

    data class Resolved(
        val url: String,
        val mimeType: String,
        val kbps: Int,
        val headers: Map<String, String>,
    )

    private val playerDir = File(filesDir, "ytmusic_players").apply { mkdirs() }

    private val http = HttpClient(OkHttp) {
        install(ContentNegotiation) {
            json(Json {
                ignoreUnknownKeys = true
                explicitNulls = false
                encodeDefaults = true
            })
        }
        install(HttpTimeout) {
            requestTimeoutMillis = 30_000
            connectTimeoutMillis = 15_000
            socketTimeoutMillis = 20_000
        }
        expectSuccess = false
    }

    private val logger = InnerTubeLogger { event ->
        if (event.level != InnerTubeLogLevel.DEBUG) {
            Log.d(TAG, "ITX ${event.tag}: ${event.message}")
        }
    }

    private val innerTube = InnerTube(http, logger = logger)

    private val configRepository = object : PlayerConfigRepository {
        private var json: String = ""
        private var at: Long = 0L
        private var source: String = PLAYER_CONFIG_URL
        private var etag: String = ""

        override val enabled: Boolean get() = true
        override val sourceUrl: String get() = source
        override val defaultSourceUrl: String get() = PLAYER_CONFIG_URL
        override var cachedJson: String
            get() = json
            set(value) { json = value }
        override var cachedAtMs: Long
            get() = at
            set(value) { at = value }
        override var cachedSourceUrl: String
            get() = source
            set(value) { source = value }
        override var cachedEtag: String
            get() = etag
            set(value) { etag = value }
    }

    private val remoteStore = RemotePlayerConfigStore(http, configRepository, logger)
    private val cipherService = YouTubeCipherService(http, remoteStore, logger)

    /**
     * Beats does not ship a BotGuard WebView minter yet. InnerTubeX excludes
     * clients that cannot work without a token; anonymous catalogue streaming
     * still resolves through the clients that do not need one. Adding a mint
     * later is a constructor argument, not a rewrite.
     */
    private val tokenProvider = object : TokenProvider {
        override val capabilities: TokenProviderCapabilities
            get() = TokenProviderCapabilities(providers = emptySet(), usesWebView = false)

        override suspend fun getPoToken(
            videoId: String,
            visitorData: String,
            cookie: String?,
        ): PoTokenResult? = null

        override suspend fun close() = Unit
    }

    private val extractor = InnerTubeExtractor(
        configParser = YtConfigParserImpl(http, innerTube, remoteStore, logger),
        cipherService = cipherService,
        innerTube = innerTube,
        tokenProvider = tokenProvider,
        logger = logger,
    )

    @Volatile
    private var cacheReady = false
    private val cacheMutex = Mutex()

    private suspend fun ensurePlayerCache() {
        if (cacheReady) return
        cacheMutex.withLock {
            if (cacheReady) return
            runCatching {
                cipherService.setPreprocessedPlayerCache(
                    read = { key -> readPlayer(key) },
                    write = { key, value -> writePlayer(key, value) },
                )
            }.onFailure { Log.w(TAG, "player cache unavailable: ${it.message}") }
            cacheReady = true
        }
    }

    suspend fun resolve(videoId: String, maxKbps: Int): Resolved? = withContext(Dispatchers.IO) {
        ensurePlayerCache()
        val session = store.load()

        innerTube.cookie = session.cookie.takeIf { it.isNotBlank() }
        innerTube.visitorData = visitorDataProvider().takeIf { it.isNotBlank() }
        innerTube.locale = YouTubeLocale(gl = "US", hl = "en")

        val stream = extractor.extract(
            videoId = videoId,
            hints = ContentHints()
                .withStreamCapabilities(
                    allowHls = false,
                    allowSabr = false,
                    allowBoundedRange = true,
                ),
            excludedClients = emptySet(),
            audioQuality = if (maxKbps <= LOW_KBPS) AudioQuality.LOW else AudioQuality.AUTO,
            clientPlaybackNonce = generateClientPlaybackNonce(),
        ) ?: return@withContext null

        if (stream.sabrBootstrap != null) return@withContext null

        val mime = stream.mimeType.orEmpty().ifBlank { "audio/mp4" }
        Resolved(
            url = stream.audioUrl,
            mimeType = if (stream.codecs.isNullOrBlank()) mime else "$mime; codecs=\"${stream.codecs}\"",
            kbps = (stream.bitrate ?: 0) / 1000,
            headers = stream.headers,
        )
    }

    private fun readPlayer(key: String): String? =
        File(playerDir, key).takeIf { it.isFile }?.readText()

    private fun writePlayer(key: String, value: String?) {
        if (value == null) {
            File(playerDir, key).delete()
            return
        }
        val tmp = File(playerDir, "$key.tmp")
        tmp.writeText(value)
        tmp.renameTo(File(playerDir, key))
        playerDir.listFiles()
            ?.filter { !it.name.endsWith(".tmp") }
            ?.sortedByDescending { it.lastModified() }
            ?.drop(KEPT_PLAYERS)
            ?.forEach { it.delete() }
    }

    private companion object {
        const val TAG = "BeatsYtMusic"
        const val LOW_KBPS = 64
        const val KEPT_PLAYERS = 3
        const val PLAYER_CONFIG_URL =
            "https://raw.githubusercontent.com/ZemerTeam/zemer-cipher/master/" +
                "library/src/main/assets/player_configs.json"
    }
}
