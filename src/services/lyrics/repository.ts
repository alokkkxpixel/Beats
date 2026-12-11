/**
 * Lyrics orchestrator.
 *
 * Word-synced providers (Apple TTML and LyricsPlus) are raced first, because
 * that is what the Apple-style sweep needs. Only when all of them miss does the
 * line-synced group (YouTube Music's own lyrics, LRCLIB) get a turn. The two
 * groups start together, so a miss costs roughly one timeout rather than two.
 *
 * Results are cached for the session; `clearLyricsCache()` drops everything.
 */
import ytMusicService from "../ytmusic/ytMusicService";
import type { LyricsQuery, LyricsResult } from "./types";
import { defaultProviders, type Provider } from "./providers";

interface CacheEntry {
  at: number;
  value: LyricsResult | null;
}

const CACHE_TTL_MS = 1000 * 60 * 60 * 12;
const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<LyricsResult | null>>();

export function clearLyricsCache(): void {
  cache.clear();
  inFlight.clear();
}

function cacheKey(query: LyricsQuery): string {
  return [
    query.title.trim().toLowerCase(),
    query.artist.trim().toLowerCase(),
    query.album?.trim().toLowerCase() ?? "",
    Math.round(query.durationSeconds ?? 0),
    query.isrc?.trim().toUpperCase() ?? "",
  ].join("|");
}

function raceProviders(providers: Provider[], query: LyricsQuery): Promise<LyricsResult | null> {
  return new Promise((resolve) => {
    if (providers.length === 0) {
      resolve(null);
      return;
    }

    let remaining = providers.length;
    let done = false;

    for (const provider of providers) {
      provider
        .load(query)
        .then((res) => {
          if (done || !res) return;
          done = true;
          resolve(res);
        })
        .catch(() => undefined)
        .finally(() => {
          remaining -= 1;
          if (!done && remaining === 0) {
            done = true;
            resolve(null);
          }
        });
    }
  });
}

const youtubeProvider = (videoId: string) => ytMusicService.getLyrics(videoId);

export async function fetchLyrics(
  query: LyricsQuery,
  options?: { getYouTube?: (videoId: string) => ReturnType<typeof youtubeProvider> },
): Promise<LyricsResult | null> {
  if (!query.title?.trim() && !query.isrc) return null;

  const key = cacheKey(query);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value;
  const running = inFlight.get(key);
  if (running) return running;

  const providers = defaultProviders(options?.getYouTube ?? youtubeProvider);
  const wordProviders = providers.filter((provider) => provider.wordSynced);
  const lineProviders = providers.filter((provider) => !provider.wordSynced);

  const task = (async () => {
    const wordPromise = raceProviders(wordProviders, query);
    const linePromise = raceProviders(lineProviders, query);
    const word = await wordPromise;
    const value = word ?? (await linePromise);
    cache.set(key, { at: Date.now(), value });
    return value;
  })();

  inFlight.set(key, task);
  try {
    return await task;
  } finally {
    inFlight.delete(key);
  }
}

/* ------------------------------------------------------------------ */
/* Track → query                                                       */
/* ------------------------------------------------------------------ */

interface TrackLike {
  id?: string | null;
  title?: string | null;
  name?: string | null;
  artist?: string | null;
  primaryArtists?: string | null;
  singers?: string | null;
  subtitle?: string | null;
  duration?: number | string | null;
  album?: { name?: string | null } | string | null;
  isrc?: string | null;
  extraPayload?: any;
}

function durationSeconds(track: TrackLike): number | null {
  const raw = track.duration;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    if (/^\d+$/.test(raw)) return Number(raw);
    const parts = raw.split(":").map(Number);
    if (parts.every((part) => Number.isFinite(part))) {
      return parts.reduce((total, part) => total * 60 + part, 0);
    }
  }
  return null;
}

/**
 * Build a provider query from a track object. The YouTube case uses the video
 * id as `title`, which is what enables the YouTube Music lyrics provider.
 */
export function queryFromTrack(track: TrackLike): LyricsQuery {
  const song = track.extraPayload?.song ?? track;
  const id = song.id ?? track.id ?? "";
  const isVideoId = /^[A-Za-z0-9_-]{11}$/.test(String(id));
  const title = String(song.title ?? song.name ?? track.title ?? track.name ?? id);

  return {
    title,
    artist: String(
      song.artist ?? song.primaryArtists ?? song.singers ?? song.subtitle ?? track.artist ?? "",
    ),
    album:
      typeof song.album === "object" && song.album
        ? song.album.name ?? null
        : typeof song.album === "string"
          ? song.album
          : null,
    durationSeconds: durationSeconds(song as TrackLike),
    isrc: song.isrc ?? song.extraPayload?.isrc ?? track.isrc ?? null,
    // Keep the video id separately addressable for the YouTube provider.
    videoId: isVideoId ? String(id) : null,
  };
}

export type { LyricsQuery, LyricsResult } from "./types";
