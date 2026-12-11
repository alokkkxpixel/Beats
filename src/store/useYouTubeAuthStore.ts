import { create } from "zustand";

import { YtMusicNative, ytMusicNativeAvailable } from "../../modules/yt-music";
import { clearLyricsCache } from "../services/lyrics/repository";
import { clearYtCache, ensureYtProxy } from "../services/ytmusic/ytMusicService";
import {
  completeYouTubeLogin,
  disconnectYouTube,
  fetchYouTubeAccount,
  isYouTubeConnectedFlag,
  loadYouTubeAccount,
  saveYouTubeAccount,
  setYouTubeConnectedFlag,
  type YtWebViewConfig,
  type YouTubeAccount,
} from "../lib/youtubeSession";

interface YouTubeAuthState {
  supported: boolean;
  connected: boolean;
  account: YouTubeAccount | null;
  hydrated: boolean;
  connecting: boolean;
  error: string | null;
  hydrate: () => Promise<void>;
  connect: (config: YtWebViewConfig) => Promise<void>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<void>;
  clearError: () => void;
}

export const useYouTubeAuthStore = create<YouTubeAuthState>((set, get) => ({
  supported: ytMusicNativeAvailable,
  connected: false,
  account: null,
  hydrated: false,
  connecting: false,
  error: null,

  hydrate: async () => {
    if (get().hydrated) return;
    if (!ytMusicNativeAvailable) {
      set({ hydrated: true, connected: false });
      return;
    }

    try {
      const session = await YtMusicNative.getSession();
      if (session.connected) {
        await ensureYtProxy().catch(() => undefined);
      }
      set({
        hydrated: true,
        connected: session.connected,
        account: session.connected ? loadYouTubeAccount() : null,
      });

      // Refresh the display fields in the background; a failure here (offline,
      // expired cookie) keeps the cached account on screen.
      if (session.connected) {
        void get().refresh();
      }
    } catch {
      set({
        hydrated: true,
        connected: isYouTubeConnectedFlag(),
        account: loadYouTubeAccount(),
      });
    }
  },

  connect: async (config) => {
    set({ connecting: true, error: null });
    try {
      const account = await completeYouTubeLogin(config);
      await ensureYtProxy().catch(() => undefined);
      set({ connecting: false, connected: true, account });
    } catch (error: any) {
      set({
        connecting: false,
        error: error?.message ?? "Could not connect YouTube Music.",
      });
      throw error;
    }
  },

  disconnect: async () => {
    await disconnectYouTube();
    clearYtCache();
    clearLyricsCache();
    set({ connected: false, account: null, error: null });
  },

  refresh: async () => {
    if (!get().connected || !ytMusicNativeAvailable) return;
    const account = await fetchYouTubeAccount();
    if (!account) return;
    const display: YouTubeAccount = {
      name: account.name ?? get().account?.name ?? null,
      email: account.email ?? get().account?.email ?? null,
      handle: account.handle ?? get().account?.handle ?? null,
      avatar: account.avatar ?? get().account?.avatar ?? null,
    };
    saveYouTubeAccount(display);
    setYouTubeConnectedFlag(true);
    set({ account: display, connected: true });
  },

  clearError: () => set({ error: null }),
}));
