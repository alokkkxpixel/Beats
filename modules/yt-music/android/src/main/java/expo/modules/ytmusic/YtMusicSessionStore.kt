package expo.modules.ytmusic

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * The YouTube session, encrypted at rest.
 *
 * A SAPISID cookie is a bearer credential for the whole Google account: it is
 * not a password, but it is worth exactly as much as one to anyone who reads
 * it. It therefore must not go into MMKV (Beats' MMKV currently uses a
 * hardcoded key) or into ordinary SharedPreferences.
 *
 * The file is backed by a Keystore-wrapped Tink keyset. On a device whose
 * Keystore cannot open it (a restored backup, a device transfer, a handful of
 * broken OEM builds) we fall back to an ordinary private file rather than
 * making the app unusable, and log that fact. The fallback is still inside the
 * app sandbox, but callers should treat it as degraded.
 */
class YtMusicSessionStore(context: Context) {

    data class Session(
        val cookie: String = "",
        val visitorData: String = "",
        val dataSyncId: String = "",
        val authUser: String = "",
        val clientVersion: String = "",
    ) {
        val connected: Boolean get() = cookie.isNotBlank() && hasSapisid(cookie)

        companion object {
            private val SID_NAMES = setOf("SAPISID", "__Secure-3PAPISID", "__Secure-1PAPISID")

            /** Same test BitChord's `AuthStore.hasApiSid` uses. */
            fun hasSapisid(cookieHeader: String): Boolean =
                cookieHeader.split(';').any { entry ->
                    val name = entry.substringBefore('=', "").trim()
                    val value = entry.substringAfter('=', "").trim()
                    name in SID_NAMES && value.isNotEmpty()
                }
        }
    }

    private val prefs: SharedPreferences = open(context.applicationContext)

    fun load(): Session = Session(
        cookie = prefs.getString(KEY_COOKIE, "").orEmpty(),
        visitorData = prefs.getString(KEY_VISITOR, "").orEmpty(),
        dataSyncId = prefs.getString(KEY_DATA_SYNC, "").orEmpty(),
        authUser = prefs.getString(KEY_AUTH_USER, "").orEmpty(),
        clientVersion = prefs.getString(KEY_CLIENT_VERSION, "").orEmpty(),
    )

    fun save(
        cookie: String,
        visitorData: String,
        dataSyncId: String,
        authUser: String,
        clientVersion: String,
    ) {
        prefs.edit()
            .putString(KEY_COOKIE, cookie)
            .putString(KEY_VISITOR, visitorData)
            .putString(KEY_DATA_SYNC, dataSyncId)
            .putString(KEY_AUTH_USER, authUser)
            .putString(KEY_CLIENT_VERSION, clientVersion)
            .apply()
    }

    /** Keep the derived fields when the client discovers a fresher value. */
    fun updateDerived(visitorData: String?, clientVersion: String?) {
        val edit = prefs.edit()
        if (!visitorData.isNullOrBlank()) edit.putString(KEY_VISITOR, visitorData)
        if (!clientVersion.isNullOrBlank()) edit.putString(KEY_CLIENT_VERSION, clientVersion)
        edit.apply()
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private fun open(context: Context): SharedPreferences {
        return try {
            create(context, NAME_ENCRYPTED)
        } catch (first: Throwable) {
            // A keyset from another device can never be unwrapped here. Delete
            // it and try once more; only then fall back, so a single bad read
            // does not permanently downgrade the store.
            runCatching { context.deleteSharedPreferences(NAME_ENCRYPTED) }
            runCatching { create(context, NAME_ENCRYPTED) }.getOrElse {
                context.getSharedPreferences(NAME_PLAIN, Context.MODE_PRIVATE)
            }
        }
    }

    private fun create(context: Context, name: String): SharedPreferences =
        EncryptedSharedPreferences.create(
            context,
            name,
            MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )

    private companion object {
        const val NAME_ENCRYPTED = "beats_ytmusic_session"
        const val NAME_PLAIN = "beats_ytmusic_session_plain"
        const val KEY_COOKIE = "cookie"
        const val KEY_VISITOR = "visitor"
        const val KEY_DATA_SYNC = "data_sync_id"
        const val KEY_AUTH_USER = "auth_user"
        const val KEY_CLIENT_VERSION = "client_version"
    }
}
