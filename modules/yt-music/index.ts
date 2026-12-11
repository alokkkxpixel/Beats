/**
 * Native YouTube Music client for Beats.
 *
 * The module owns the two things JavaScript cannot do reliably on Android:
 *
 *  1. InnerTube requests signed with a real SAPISID cookie (`SAPISIDHASH`),
 *     which is what turns "public catalogue" into "my library".
 *  2. Stream extraction. YouTube returns ciphered / `n`-throttled URLs; the
 *     Kotlin side resolves them through InnerTubeX (the same engine BitChord
 *     uses) and exposes a stable loopback URL for the existing Nitro player
 *     and download manager.
 *
 * Everything else — parsing shelves, transforming to Beats' `SongDetail`,
 * lyrics providers — stays in TypeScript so it can be fixed with an OTA
 * update instead of a new APK.
 */
import { requireNativeModule } from "expo";

export type YtClientName = "WEB_REMIX" | "ANDROID_MUSIC" | "WEB";

export interface YtSessionInfo {
  connected: boolean;
  visitorData: string;
  dataSyncId: string;
  authUser: string;
  clientVersion: string;
  proxyPort: number;
  proxyToken: string;
}

export interface YtResolvedStream {
  ok: boolean;
  videoId: string;
  url: string;
  mimeType: string;
  kbps: number;
  headers: Record<string, string>;
}

export interface YtBootstrapInfo {
  visitorData: string;
  clientVersion: string;
}

let Native: any = null;
let loadError: string | null = null;

try {
  Native = requireNativeModule("YtMusic");
} catch (error: any) {
  loadError = error?.message ?? String(error);
}

/** True only in a development build / prebuild. False in Expo Go and on web. */
export const ytMusicNativeAvailable = Native != null;
export const ytMusicNativeLoadError = loadError;

function call<T>(method: string, ...args: unknown[]): Promise<T> {
  if (!Native) {
    return Promise.reject(
      new Error(
        "YtMusic native module is not installed. Run `npx expo prebuild` and a development build.",
      ),
    );
  }
  return Native[method](...args) as Promise<T>;
}

/**
 * Several native methods return JSON strings for the same reason as `request`:
 * a string crosses the JSI boundary without any conversion surprises. Accept
 * both the encoded and the already-decoded form so an older APK keeps working.
 */
function decode<T>(raw: unknown): T {
  if (typeof raw === "string") return JSON.parse(raw) as T;
  return raw as T;
}

async function callJson<T>(method: string, ...args: unknown[]): Promise<T> {
  return decode<T>(await call<unknown>(method, ...args));
}

export const YtMusicNative = {
  /** Persist a WebView-harvested YouTube session in Android Keystore storage. */
  setSession: (
    cookie: string,
    visitorData: string,
    dataSyncId: string,
    authUser: string,
    clientVersion: string,
  ) => call<boolean>("setSession", cookie, visitorData, dataSyncId, authUser, clientVersion),

  clearSession: () => call<boolean>("clearSession"),

  /** Session metadata. Never returns the cookie itself. */
  getSession: () => callJson<YtSessionInfo>("getSession"),

  /** Fetch visitor data + the live WEB_REMIX client version. */
  bootstrap: () => callJson<YtBootstrapInfo>("bootstrap"),

  /**
   * Raw InnerTube POST. `body` is merged with the client context and the
   * signed-in session headers. The response is returned verbatim so the
   * TypeScript parser can follow YouTube's layout changes without a rebuild.
   */
  request: async (
    endpoint: string,
    body: Record<string, unknown> = {},
    client: YtClientName = "WEB_REMIX",
  ): Promise<any> => {
    const raw = await call<string>("request", endpoint, JSON.stringify(body), client);
    try {
      if (typeof raw !== "string") return raw;
      return raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(`InnerTube returned non-JSON for ${endpoint}`);
    }
  },

  /** Resolve a playable stream (InnerTubeX cipher + PoToken tiers). */
  resolveStream: async (videoId: string, maxKbps = 256): Promise<YtResolvedStream> => {
    const raw = await call<string>("resolveStream", videoId, maxKbps);
    return decode<YtResolvedStream>(raw);
  },

  /** Start (lazily) and describe the loopback audio proxy. */
  proxyInfo: () => callJson<{ port: number; token: string; base: string }>("proxyInfo"),

  /**
   * Confirm the harvested cookie really is signed in, and read the live client
   * version from the Music page. Used by the login screen before saving.
   */
  probePageConfig: () =>
    callJson<{ loggedIn: boolean; clientVersion: string; visitorData: string }>(
      "probePageConfig",
    ),
};
