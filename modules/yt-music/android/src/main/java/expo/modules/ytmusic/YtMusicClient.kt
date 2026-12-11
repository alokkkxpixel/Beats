package expo.modules.ytmusic

import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit

/**
 * A deliberately small InnerTube client.
 *
 * It does one job: POST a JSON body to `music.youtube.com/youtubei/v1/<endpoint>`
 * with the client context and, when there is one, a real signed-in session.
 * The response is returned untouched — parsing lives in TypeScript so a shelf
 * rename can be fixed over the air.
 *
 * The SAPISIDHASH scheme is Google's: SHA-1 over
 * `"<unix-seconds> <SAPISID> https://music.youtube.com"`, sent as
 * `Authorization: SAPISIDHASH <unix-seconds>_<hex>`. No OAuth token is minted
 * or stored.
 */
class YtMusicClient(private val store: YtMusicSessionStore) {

    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .build()

    @Volatile
    private var session: YtMusicSessionStore.Session = store.load()

    @Volatile
    private var visitorData: String = session.visitorData

    @Volatile
    private var clientVersion: String = session.clientVersion.ifBlank { DEFAULT_WEB_REMIX_VERSION }

    fun updateSession(next: YtMusicSessionStore.Session) {
        session = next
        visitorData = next.visitorData
        if (next.clientVersion.isNotBlank()) clientVersion = next.clientVersion
    }

    fun clearSession() {
        session = YtMusicSessionStore.Session()
        visitorData = ""
        clientVersion = DEFAULT_WEB_REMIX_VERSION
    }

    internal fun currentVisitorData(): String = visitorData

    internal fun currentClientVersion(): String = clientVersion

    internal fun currentCookie(): String? = session.cookie.takeIf { it.isNotBlank() }

    /**
     * Fetch the two values YouTube expects on every request but never hands
     * out through a documented API: a visitor id and the current WEB_REMIX
     * client version.
     *
     * Both are cached. The client version moves every few days; if the live
     * page cannot be read the last known value (or the pinned fallback) keeps
     * requests working.
     */
    suspend fun bootstrap(): JSONObject = withContext(Dispatchers.IO) {
        if (visitorData.isBlank()) {
            runCatching { fetchVisitorData() }
                .onFailure { Log.w(TAG, "visitor data unavailable: ${it.message}") }
                .getOrNull()
                ?.let { visitorData = it }
        }
        runCatching { fetchClientVersion() }
            .onFailure { Log.w(TAG, "client version unavailable: ${it.message}") }
            .getOrNull()
            ?.takeIf { it.isNotBlank() }
            ?.let { clientVersion = it }

        store.updateDerived(visitorData, clientVersion)
        JSONObject()
            .put("visitorData", visitorData)
            .put("clientVersion", clientVersion)
    }

    suspend fun request(
        endpoint: String,
        bodyJson: String,
        clientName: String,
    ): String = withContext(Dispatchers.IO) {
        if (endpoint.isBlank() || endpoint.contains("..") || endpoint.startsWith("/")) {
            throw IllegalArgumentException("Invalid InnerTube endpoint: $endpoint")
        }

        val body = if (bodyJson.isBlank()) JSONObject() else JSONObject(bodyJson)
        body.put("context", contextFor(clientName))

        val builder = Request.Builder()
            .url("$MUSIC_BASE/$endpoint?prettyPrint=false")
            .post(body.toString().toRequestBody(JSON))
            .header("Content-Type", "application/json")
            .header("Accept", "application/json")
            .header("Origin", MUSIC_ORIGIN)
            .header("Referer", "$MUSIC_ORIGIN/")
            .header("User-Agent", userAgentFor(clientName))
            .header("X-YouTube-Client-Name", numericClientId(clientName))
            .header("X-YouTube-Client-Version", versionFor(clientName))
            .header("X-Goog-Visitor-Id", visitorData)

        session.cookie.takeIf { it.isNotBlank() }?.let { builder.header("Cookie", it) }
        session.authUser.takeIf { it.isNotBlank() }?.let { builder.header("X-Goog-AuthUser", it) }
        sapisidAuthHeader()?.let { builder.header("Authorization", it) }

        http.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                // 401/403 here usually means the cookie expired. The caller
                // turns this into "reconnect YouTube Music", not a crash.
                throw IOException(
                    "InnerTube $endpoint failed (${response.code}): ${text.take(400)}",
                )
            }
            text
        }
    }

    /**
     * The current page config, used by the login screen to confirm that the
     * WebView really is signed in before a cookie is saved. A cookie jar can
     * hold a Google session that is not a YouTube session yet; `LOGGED_IN` is
     * the page's own answer to that question.
     */
    suspend fun probePageConfig(): JSONObject = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$MUSIC_ORIGIN/")
            .get()
            .header("User-Agent", userAgentFor("WEB_REMIX"))
            .apply { session.cookie.takeIf { it.isNotBlank() }?.let { header("Cookie", it) } }
            .build()

        val html = http.newCall(request).execute().use { it.body?.string().orEmpty() }
        val version = VERSION_REGEX.find(html)?.groupValues?.getOrNull(1)
        val loggedIn = html.contains("\"LOGGED_IN\":true") || html.contains("\"LOGGED_IN\": true")
        JSONObject()
            .put("loggedIn", loggedIn)
            .put("clientVersion", version ?: clientVersion)
            .put("visitorData", visitorData)
    }

    private fun contextFor(clientName: String): JSONObject {
        val client = JSONObject()
            .put("clientName", clientName)
            .put("clientVersion", versionFor(clientName))
            .put("hl", "en")
            .put("gl", "US")
            .put("visitorData", visitorData)

        when (clientName) {
            "ANDROID_MUSIC" -> client
                .put("osName", "Android")
                .put("osVersion", "14")
                .put("androidSdkVersion", 34)
                .put("userAgent", userAgentFor(clientName))
            "WEB" -> client.put("userAgent", userAgentFor(clientName))
            else -> client
                .put("osName", "Windows")
                .put("osVersion", "10.0")
                .put("userAgent", userAgentFor(clientName))
        }

        return JSONObject()
            .put("client", client)
            .put("user", JSONObject().put("lockedSafetyMode", false))
    }

    private fun versionFor(clientName: String): String = when (clientName) {
        "ANDROID_MUSIC" -> ANDROID_MUSIC_VERSION
        "WEB" -> WEB_VERSION
        else -> clientVersion.ifBlank { DEFAULT_WEB_REMIX_VERSION }
    }

    private fun numericClientId(clientName: String): String = when (clientName) {
        "ANDROID_MUSIC" -> "21"
        "WEB" -> "1"
        else -> "67"
    }

    private fun userAgentFor(clientName: String): String = when (clientName) {
        "ANDROID_MUSIC" ->
            "com.google.android.apps.youtube.music/$ANDROID_MUSIC_VERSION " +
                "(Linux; U; Android 14) gzip"
        else -> WEB_USER_AGENT
    }

    /** `SAPISIDHASH <seconds>_<sha1(seconds + " " + SAPISID + " " + origin)>`. */
    private fun sapisidAuthHeader(): String? {
        val cookie = session.cookie.takeIf { it.isNotBlank() } ?: return null
        val sapisid = cookie.split(';')
            .map { it.trim() }
            .firstOrNull { entry ->
                entry.substringBefore('=').trim() in SID_NAMES &&
                    entry.substringAfter('=', "").trim().isNotEmpty()
            }
            ?.substringAfter('=', "")
            ?.trim()
            ?: return null

        val seconds = System.currentTimeMillis() / 1000L
        val digest = sha1("$seconds $sapisid $MUSIC_ORIGIN")
        return "SAPISIDHASH ${seconds}_$digest"
    }

    private fun sha1(value: String): String =
        MessageDigest.getInstance("SHA-1")
            .digest(value.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it.toInt() and 0xff) }

    private suspend fun fetchVisitorData(): String? {
        val request = Request.Builder()
            .url("https://www.youtube.com/sw.js_data")
            .get()
            .header("User-Agent", WEB_USER_AGENT)
            .apply { session.cookie.takeIf { it.isNotBlank() }?.let { header("Cookie", it) } }
            .build()

        val body = http.newCall(request).execute().use { it.body?.string().orEmpty() }
        return VISITOR_REGEX.find(body)?.value
    }

    private fun fetchClientVersion(): String? {
        val request = Request.Builder()
            .url("$MUSIC_ORIGIN/")
            .get()
            .header("User-Agent", WEB_USER_AGENT)
            .apply { session.cookie.takeIf { it.isNotBlank() }?.let { header("Cookie", it) } }
            .build()

        val html = http.newCall(request).execute().use { it.body?.string().orEmpty() }
        return VERSION_REGEX.find(html)?.groupValues?.getOrNull(1)
    }

    private companion object {
        const val TAG = "BeatsYtMusic"
        const val MUSIC_BASE = "https://music.youtube.com/youtubei/v1"
        const val MUSIC_ORIGIN = "https://music.youtube.com"
        const val DEFAULT_WEB_REMIX_VERSION = "1.20250101.01.00"
        const val ANDROID_MUSIC_VERSION = "7.21.50"
        const val WEB_VERSION = "2.20250101.00.00"
        const val WEB_USER_AGENT =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        val JSON = "application/json".toMediaType()
        val SID_NAMES = setOf("SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID")
        val VISITOR_REGEX = Regex("""Cg[A-Za-z0-9_%-]{40,}""")
        val VERSION_REGEX = Regex(""""INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"""")
    }
}
