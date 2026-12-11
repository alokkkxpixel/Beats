/**
 * YouTube Music session plumbing.
 *
 * The cookie itself never reaches JavaScript beyond the moment it is handed to
 * the native module: the native side stores it in Android Keystore-backed
 * encrypted storage and only ever returns metadata. What lives in MMKV here is
 * the account's *display* data (name, email, avatar) plus the connected flag.
 *
 * Clerk identity is deliberately separate — signing out of Clerk does not sign
 * out of YouTube, and vice versa.
 */
import CookieManager from "@react-native-cookies/cookies";

import { YtMusicNative } from "../../modules/yt-music";
import { parseAccountMenu } from "../services/ytmusic/parse";
import type { YtAccount } from "../services/ytmusic/types";
import { storage } from "./storage";

const ACCOUNT_KEY = "ytmusic-account";
const CONNECTED_KEY = "ytmusic-connected";

export interface YtWebViewConfig {
  authUser: string;
  dataSyncId: string;
  visitorData: string;
  clientVersion: string;
  loggedIn: boolean;
}

export interface YouTubeAccount {
  name: string | null;
  email: string | null;
  handle: string | null;
  avatar: string | null;
}

const COOKIE_ORIGINS = [
  "https://music.youtube.com",
  "https://www.youtube.com",
  "https://accounts.google.com",
];

/**
 * Merge the cookie jars for every origin the login flow touched into one
 * `name=value; name=value` header. Google splits the session across them, and
 * `SAPISIDHASH` needs the `SAPISID` cookie specifically.
 */
export async function collectYouTubeCookies(): Promise<string> {
  const merged = new Map<string, string>();

  for (const origin of COOKIE_ORIGINS) {
    try {
      const jar = await CookieManager.get(origin, true);
      for (const [name, cookie] of Object.entries(jar ?? {})) {
        // Keep the first jar that has a name: the music.youtube.com cookies
        // are the session we just created, and they must not be overwritten by
        // an older accounts.google.com value.
        if (cookie?.value && !merged.has(name)) merged.set(name, cookie.value);
      }
    } catch {
      // A missing jar is normal before login.
    }
  }

  return [...merged.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

/** Ask the native client who is signed in. Returns null when it cannot tell. */
export async function fetchYouTubeAccount(): Promise<YtAccount | null> {
  try {
    const json = await YtMusicNative.request("account/account_menu", {});
    const account = parseAccountMenu(json);
    return account.signedIn ? account : null;
  } catch {
    return null;
  }
}

/**
 * Finish the login once the WebView has read `ytcfg` and the cookie jar is
 * populated: persist the session, confirm the page agrees it is signed in, then
 * read the account header.
 */
export async function completeYouTubeLogin(
  config: YtWebViewConfig,
): Promise<YouTubeAccount | null> {
  const cookie = await collectYouTubeCookies();
  if (!cookie.includes("SAPISID") && !cookie.includes("__Secure-3PAPISID")) {
    throw new Error("Google did not set a session cookie. Try signing in again.");
  }

  await YtMusicNative.setSession(
    cookie,
    config.visitorData,
    config.dataSyncId,
    config.authUser || "0",
    config.clientVersion,
  );

  const probe = await YtMusicNative.probePageConfig().catch(() => null);
  if (probe && probe.loggedIn === false) {
    throw new Error("YouTube accepted the cookie but the page is not signed in.");
  }

  const account = await fetchYouTubeAccount();
  const display: YouTubeAccount = {
    name: account?.name ?? null,
    email: account?.email ?? null,
    handle: account?.handle ?? null,
    avatar: account?.avatar ?? null,
  };

  saveYouTubeAccount(display);
  storage.set(CONNECTED_KEY, true);
  return display;
}

export function saveYouTubeAccount(account: YouTubeAccount | null): void {
  if (!account) {
    storage.remove(ACCOUNT_KEY);
    return;
  }
  storage.set(ACCOUNT_KEY, JSON.stringify(account));
}

export function loadYouTubeAccount(): YouTubeAccount | null {
  const raw = storage.getString(ACCOUNT_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as YouTubeAccount;
  } catch {
    return null;
  }
}

export function isYouTubeConnectedFlag(): boolean {
  return storage.getBoolean(CONNECTED_KEY) ?? false;
}

export function setYouTubeConnectedFlag(connected: boolean): void {
  storage.set(CONNECTED_KEY, connected);
  if (!connected) storage.remove(ACCOUNT_KEY);
}

export async function disconnectYouTube(): Promise<void> {
  await YtMusicNative.clearSession().catch(() => undefined);
  setYouTubeConnectedFlag(false);
}
