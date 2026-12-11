package expo.modules.ytmusic

import android.util.Log
import fi.iki.elonen.NanoHTTPD
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.runBlocking

/**
 * A loopback audio server in front of the extractor.
 *
 * Why this exists: the player and download manager already accept an ordinary
 * URL and nothing else. `googlevideo` URLs are tied to the requesting client
 * (User-Agent, cookies), expire in a few hours, and are not stable enough to
 * put in a queue. Serving `http://127.0.0.1:<port>/audio/<videoId>` gives the
 * app one stable URL:
 *
 *  - the extractor runs on demand, with the signed-in session;
 *  - Range headers are forwarded, so seeking works;
 *  - a 403/410 re-resolves instead of failing the track;
 *  - the player/download code stays completely unchanged.
 *
 * The server binds to loopback only and requires a random per-launch token,
 * so another app on the device cannot use it as an open YouTube proxy.
 */
class YtMusicProxy(
    private val streams: YtMusicStreams,
    val token: String,
) {

    private data class Cached(
        val url: String,
        val headers: Map<String, String>,
        val mimeType: String,
        val expiresAt: Long,
    )

    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    private val cache = ConcurrentHashMap<String, Cached>()
    private var server: NanoHTTPD? = null

    @Volatile
    var port: Int = 0
        private set

    @Synchronized
    fun start(): Int {
        if (server != null) return port

        var last: IOException? = null
        for (candidate in PORTS) {
            val instance = object : NanoHTTPD(candidate) {
                override fun serve(session: IHTTPSession): Response = handle(session)
            }
            try {
                instance.start(5_000, false)
                server = instance
                port = candidate
                Log.d(TAG, "loopback proxy on 127.0.0.1:$port")
                return port
            } catch (error: IOException) {
                last = error
                runCatching { instance.stop() }
            }
        }
        throw last ?: IOException("Could not bind the audio proxy")
    }

    fun stop() {
        runCatching { server?.stop() }
        server = null
    }

    private fun handle(session: NanoHTTPD.IHTTPSession): NanoHTTPD.Response {
        return try {
            val segments = session.uri.trim('/').split('/')
            if (segments.size < 2 || segments[0] != "audio") {
                return text(NanoHTTPD.Response.Status.NOT_FOUND, "not found")
            }

            val videoId = segments[1]
                .removeSuffix(".m4a")
                .removeSuffix(".webm")
                .removeSuffix(".opus")
            if (!VIDEO_ID.matches(videoId)) {
                return text(NanoHTTPD.Response.Status.BAD_REQUEST, "bad video id")
            }

            val supplied = session.parameters["token"]?.firstOrNull()
                ?: session.headers["x-yt-token"]
            if (supplied != token) {
                return text(NanoHTTPD.Response.Status.FORBIDDEN, "forbidden")
            }

            val kbps = session.parameters["kbps"]?.firstOrNull()
                ?.toIntOrNull()
                ?.coerceIn(MIN_KBPS, MAX_KBPS)
                ?: MAX_KBPS
            val head = session.method == NanoHTTPD.Method.HEAD
            val range = session.headers["range"]?.takeIf { it.startsWith("bytes=") }

            upstream(videoId, kbps, range, head)
        } catch (error: Throwable) {
            Log.w(TAG, "proxy failed: ${error.message}")
            text(NanoHTTPD.Response.Status.INTERNAL_ERROR, error.message ?: "proxy error")
        }
    }

    private fun upstream(
        videoId: String,
        kbps: Int,
        range: String?,
        head: Boolean,
    ): NanoHTTPD.Response {
        val key = "$videoId:$kbps"
        var entry = cache[key]?.takeIf { it.expiresAt > System.currentTimeMillis() }
            ?: resolve(videoId, kbps)?.also { cache[key] = it }
            ?: return text(NanoHTTPD.Response.Status.INTERNAL_ERROR, "stream unavailable")

        var response = execute(entry, range)
        if (response.code == 403 || response.code == 410) {
            response.close()
            cache.remove(key)
            entry = resolve(videoId, kbps)
                ?: return text(NanoHTTPD.Response.Status.INTERNAL_ERROR, "stream expired")
            cache[key] = entry
            response = execute(entry, range)
        }

        if (!response.isSuccessful && response.code != 206) {
            val code = response.code
            response.close()
            return text(NanoHTTPD.Response.Status.INTERNAL_ERROR, "upstream $code")
        }

        val body = response.body
            ?: return text(NanoHTTPD.Response.Status.INTERNAL_ERROR, "empty stream")

        val length = body.contentLength()
        val mime = entry.mimeType.substringBefore(';').ifBlank { "audio/mp4" }
        val status = if (response.code == 206) {
            NanoHTTPD.Response.Status.PARTIAL_CONTENT
        } else {
            NanoHTTPD.Response.Status.OK
        }

        val out: NanoHTTPD.Response = when {
            head -> NanoHTTPD.newFixedLengthResponse(status, mime, ByteArrayInputStream(ByteArray(0)), length)
            length >= 0 -> NanoHTTPD.newFixedLengthResponse(status, mime, body.byteStream(), length)
            else -> NanoHTTPD.newChunkedResponse(status, mime, body.byteStream())
        }

        out.addHeader("Accept-Ranges", "bytes")
        out.addHeader("Cache-Control", "no-store")
        response.header("Content-Range")?.let { out.addHeader("Content-Range", it) }
        response.header("Content-Type")?.let { out.addHeader("Content-Type", it) }
        return out
    }

    private fun resolve(videoId: String, kbps: Int): Cached? {
        val stream = runBlocking { streams.resolve(videoId, kbps) } ?: return null
        return Cached(
            url = stream.url,
            headers = stream.headers,
            mimeType = stream.mimeType,
            // googlevideo URLs live ~6 h; re-resolve well before that.
            expiresAt = System.currentTimeMillis() + CACHE_MS,
        )
    }

    private fun execute(entry: Cached, range: String?): okhttp3.Response {
        val builder = Request.Builder()
            .url(entry.url)
            .get()
            .header("Accept", "*/*")

        entry.headers.forEach { (name, value) ->
            if (!name.equals("host", true) && !name.equals("content-length", true)) {
                builder.header(name, value)
            }
        }
        if (range != null) builder.header("Range", range)

        return http.newCall(builder.build()).execute()
    }

    private fun text(status: NanoHTTPD.Response.Status, message: String) =
        NanoHTTPD.newFixedLengthResponse(status, "text/plain", message)

    companion object {
        private const val TAG = "BeatsYtMusic"
        private const val MIN_KBPS = 64
        private const val MAX_KBPS = 256
        private const val CACHE_MS = 20 * 60 * 1000L
        private val PORTS = (47653..47662).toList()
        private val VIDEO_ID = Regex("""[A-Za-z0-9_-]{11}""")
    }
}
