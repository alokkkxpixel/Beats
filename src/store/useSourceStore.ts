import { create } from "zustand";

import { ytMusicNativeAvailable } from "../../modules/yt-music";

/**
 * Beats now has exactly one music backend: YouTube Music.
 *
 * The store stays as a tiny compatibility shim because a few screens still ask
 * whether the native module exists. There is no JioSaavn option and no runtime
 * switching.
 */
export type MusicSource = "youtube";

interface SourceState {
  source: MusicSource;
  /** True only when the YouTube native module is present in this build. */
  ytSupported: boolean;
  /** Kept for compatibility; YouTube is already the only source. */
  setSource: (_source: MusicSource) => void;
  toggle: () => void;
}

export const useSourceStore = create<SourceState>(() => ({
  source: "youtube",
  ytSupported: ytMusicNativeAvailable,
  setSource: () => undefined,
  toggle: () => undefined,
}));

/** Non-reactive read for service code (outside React). */
export const currentMusicSource = (): MusicSource => "youtube";
export const isYoutubeSource = () => true;

/** YouTube is always the backend, so a source choice is always "saved". */
export const hasSavedMusicSource = (): boolean => true;
