package expo.modules.ytmusic

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.util.UUID

/**
 * Expo module surface. Everything crosses the bridge as JSON strings, which
 * avoids JSI conversion issues with nested arrays/maps and keeps the parser in
 * TypeScript where it is easy to update.
 */
class YtMusicModule : Module() {

    private var store: YtMusicSessionStore? = null
    private var client: YtMusicClient? = null
    private var streams: YtMusicStreams? = null
    private var proxy: YtMusicProxy? = null

    private fun context(): Context =
        appContext.reactContext ?: throw IllegalStateException("No Android context")

    @Synchronized
    private fun components(): Triple<YtMusicSessionStore, YtMusicClient, YtMusicStreams> {
        val context = context()
        val existingStore = store
        val existingClient = client
        val existingStreams = streams
        if (existingStore != null && existingClient != null && existingStreams != null) {
            return Triple(existingStore, existingClient, existingStreams)
        }

        val nextStore = existingStore ?: YtMusicSessionStore(context)
        val nextClient = existingClient ?: YtMusicClient(nextStore)
        val nextStreams = existingStreams ?: YtMusicStreams(
            filesDir = context.filesDir,
            store = nextStore,
            visitorDataProvider = { nextClient.currentVisitorData() },
        )

        store = nextStore
        client = nextClient
        streams = nextStreams
        return Triple(nextStore, nextClient, nextStreams)
    }

    @Synchronized
    private fun proxy(): YtMusicProxy {
        proxy?.let { return it }
        val (_, _, streams) = components()
        val token = UUID.randomUUID().toString().replace("-", "")
        val created = YtMusicProxy(streams, token)
        created.start()
        proxy = created
        return created
    }

    private fun sessionJson(): String {
        val (store, client, _) = components()
        val session = store.load()
        val running = runCatching { proxy() }.getOrNull()
        return JSONObject()
            .put("connected", session.connected)
            .put("visitorData", session.visitorData.ifBlank { client.currentVisitorData() })
            .put("dataSyncId", session.dataSyncId)
            .put("authUser", session.authUser)
            .put("clientVersion", session.clientVersion.ifBlank { client.currentClientVersion() })
            .put("proxyPort", running?.port ?: 0)
            .put("proxyToken", running?.token ?: "")
            .toString()
    }

    override fun definition() = ModuleDefinition {
        Name("YtMusic")
        Events("onSessionChanged")

        AsyncFunction("setSession") {
                cookie: String,
                visitorData: String,
                dataSyncId: String,
                authUser: String,
                clientVersion: String
            ->
            val (store, client, _) = components()
            store.save(cookie, visitorData, dataSyncId, authUser, clientVersion)
            client.updateSession(store.load())
            sendEvent("onSessionChanged", mapOf("connected" to true))
            true
        }

        AsyncFunction("clearSession") {
            val (store, client, _) = components()
            store.clear()
            client.clearSession()
            sendEvent("onSessionChanged", mapOf("connected" to false))
            true
        }

        AsyncFunction("getSession") {
            sessionJson()
        }

        AsyncFunction("bootstrap").SuspendBody<String> {
            val (_, client, _) = components()
            client.bootstrap().toString()
        }

        AsyncFunction("request").SuspendBody { endpoint: String, bodyJson: String, clientName: String? ->
            val (_, client, _) = components()
            client.request(endpoint, bodyJson, clientName ?: "WEB_REMIX")
        }

        AsyncFunction("resolveStream").SuspendBody { videoId: String, maxKbps: Int ->
            val (_, _, streams) = components()
            val resolved = streams.resolve(videoId, maxKbps)
                ?: throw IllegalStateException("No playable stream for $videoId")
            JSONObject()
                .put("ok", true)
                .put("videoId", videoId)
                .put("url", resolved.url)
                .put("mimeType", resolved.mimeType)
                .put("kbps", resolved.kbps)
                .put("headers", JSONObject(resolved.headers as Map<*, *>))
                .toString()
        }

        AsyncFunction("proxyInfo") {
            val running = proxy()
            JSONObject()
                .put("port", running.port)
                .put("token", running.token)
                .put("base", "http://127.0.0.1:${running.port}")
                .toString()
        }

        AsyncFunction("probePageConfig").SuspendBody<String> {
            val (_, client, _) = components()
            client.probePageConfig().toString()
        }

        OnDestroy {
            proxy?.stop()
            proxy = null
        }
    }
}
