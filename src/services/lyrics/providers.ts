/**
 * Lyric providers, in the order that actually produces Apple Music-style
 * word-by-word timing.
 *
 *  - `lrc.red` serves Apple's own TTML, per syllable, filed by ISRC.
 *  - `BetterLyrics` serves the same TTML catalogue keyed on title/artist.
 *  - `BiniLyrics` serves it too, and can match a recording by ISRC.
 *  - `LyricsPlus` aggregates Apple/QQ/Musixmatch with syllable timings but
 *    volunteer hosting.
 *  - YouTube Music's own timed lyrics and LRCLIB are line-synced fallbacks.
 *
 * Every function returns `null` instead of throwing; a miss is normal.
 */
import { parseAnyLyrics, parseEnhancedLrc, parsePlainLrc, parsePlainText, unescapeTtml, wordsFromRuns } from "./lrc";
import { decodeEntities, parseTtml } from "./ttml";
import type { LyricLine, LyricsQuery, LyricsResult } from "./types";

const TIMEOUT_MS = 6500;

async function fetchText(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: {
        Accept: "text/plain, application/json, application/xml, text/xml, */*",
        "User-Agent": "Beats/1.0 (Android)",
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson<T>(url: string): Promise<T | null> {
  const text = await fetchText(url);
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const qs = (params: Record<string, string | number | null | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && `${value}`.length > 0) {
      search.set(key, String(value));
    }
  }
  return search.toString();
};

const result = (source: string, lines: LyricLine[]): LyricsResult | null => {
  const usable = lines.filter((line) => line.text.trim().length > 0 || line.words.length > 0);
  if (usable.length === 0) return null;
  return { source, lines: usable, wordSynced: usable.some((line) => line.words.length > 0) };
};

/* ------------------------------------------------------------------ */
/* Title matching                                                      */
/* ------------------------------------------------------------------ */

const BRACKETED = /[([][^)\]]*[)\]]/g;
const ARTIST_SEPARATORS =
  /\s*(?:,|&|;|\/|\s+and\s+|\s+x\s+|\s+with\s+|\s+feat\.?\s+|\s+ft\.?\s+)\s*/i;
const VERSION_WORDS = new Set([
  "live", "remix", "remixed", "mix", "acoustic", "unplugged", "instrumental",
  "karaoke", "cappella", "acapella", "demo", "edit", "version", "cover",
  "sped", "slowed", "reverb", "nightcore", "lofi", "orchestral", "extended",
]);

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const coreOf = (title: string) =>
  normalize(title.replace(BRACKETED, " ").split(" - ")[0]) || normalize(title);

function versionOf(title: string): Set<string> {
  const extras =
    (title.match(BRACKETED) ?? []).join(" ") + " " + (title.includes(" - ") ? title.split(" - ").slice(1).join(" ") : "");
  return new Set(
    normalize(extras)
      .split(" ")
      .filter((word) => VERSION_WORDS.has(word)),
  );
}

const artistsOf = (artist: string) =>
  new Set(artist.split(ARTIST_SEPARATORS).map(normalize).filter(Boolean));

interface ScoredHit {
  title?: string | null;
  artist?: string | null;
  duration?: number | null;
  isrc?: string | null;
}

/**
 * The hit that is this recording, or null if none is sure to be. A miss is
 * recoverable; wrong words scrolling in time with the right song is not.
 */
function pickHit<T extends ScoredHit>(
  hits: T[],
  title: string,
  artist: string,
  durationMs: number,
): T | null {
  const wantedTitle = coreOf(title);
  const wantedVersion = versionOf(title);
  const wantedArtists = artistsOf(artist);
  const seconds = durationMs / 1000;

  const distance = (hit: T) =>
    durationMs > 0 && typeof hit.duration === "number" ? Math.abs(hit.duration - seconds) : 0;

  const passing = hits.filter((hit) => {
    if (!hit.title) return false;
    if (coreOf(hit.title) !== wantedTitle) return false;
    const hitVersion = versionOf(hit.title);
    if (hitVersion.size !== wantedVersion.size) return false;
    for (const word of wantedVersion) if (!hitVersion.has(word)) return false;
    const hitArtists = artistsOf(hit.artist ?? "");
    if (wantedArtists.size > 0 && ![...hitArtists].some((value) => wantedArtists.has(value))) {
      return false;
    }
    return distance(hit) <= 3;
  });

  passing.sort((a, b) => distance(a) - distance(b));
  return passing[0] ?? null;
}

const secondsOf = (query: LyricsQuery) => Math.max(0, Math.round(query.durationSeconds ?? 0));

/* ------------------------------------------------------------------ */
/* lrc.red — Apple TTML by ISRC                                        */
/* ------------------------------------------------------------------ */

interface LrcRedHit {
  isrc?: string | null;
  title?: string | null;
  artist?: string | null;
  album?: string | null;
  year?: number | null;
  duration?: number | null;
}

const LRC_RED_ISRC = /[A-Z]{2}[A-Z0-9]{3}\d{7}/;

export async function fromLrcRed(query: LyricsQuery): Promise<LyricsResult | null> {
  const known = query.isrc?.trim().toUpperCase();
  if (known && LRC_RED_ISRC.test(known)) {
    const ttml = await fetchText(`https://lrc.red/s/${known}.ttml`);
    if (ttml) {
      const lines = parseTtml(unescapeTtml(ttml));
      if (lines.length) return result("lrc.red", lines);
    }
  }

  const response = await fetchJson<{ hits?: LrcRedHit[] }>(
    `https://lrc.red/search.json?${qs({ q: `${query.title} ${query.artist}`.trim() })}`,
  );
  const hit = response?.hits ? pickHit(response.hits, query.title, query.artist, (query.durationSeconds ?? 0) * 1000) : null;
  const isrc = hit?.isrc?.toUpperCase();
  if (!isrc || !LRC_RED_ISRC.test(isrc)) return null;

  const ttml = await fetchText(`https://lrc.red/s/${isrc}.ttml`);
  if (!ttml) return null;
  return result("lrc.red", parseTtml(unescapeTtml(ttml)));
}

/* ------------------------------------------------------------------ */
/* BetterLyrics — Apple TTML by name                                   */
/* ------------------------------------------------------------------ */

export async function fromBetterLyrics(query: LyricsQuery): Promise<LyricsResult | null> {
  const body = await fetchText(
    `https://lyrics-api.boidu.dev/getLyrics?${qs({
      s: query.title,
      a: query.artist,
      d: secondsOf(query) || undefined,
      al: query.album ?? undefined,
    })}`,
  );
  if (!body) return null;
  return result("BetterLyrics", parseAnyLyrics(unescapeTtml(body), parseTtml));
}

/* ------------------------------------------------------------------ */
/* BiniLyrics — Apple TTML by name or ISRC                             */
/* ------------------------------------------------------------------ */

interface BiniHit {
  track_name?: string | null;
  artist_name?: string | null;
  album_name?: string | null;
  duration?: number | null;
  isrc?: string | null;
  lyricsUrl?: string | null;
}

export async function fromBiniLyrics(query: LyricsQuery): Promise<LyricsResult | null> {
  const isrc = query.isrc?.trim();
  const search = await fetchJson<{ results?: BiniHit[] }>(
    `https://lyrics-api.binimum.org/?${qs(
      isrc
        ? { isrc }
        : {
            track: query.title,
            artist: query.artist,
            album: query.album ?? undefined,
            duration: secondsOf(query) || undefined,
          },
    )}`,
  );
  const results = search?.results ?? [];
  const hit = isrc ? results[0] : pickHit(results, query.title, query.artist, (query.durationSeconds ?? 0) * 1000);
  const url = hit?.lyricsUrl;
  if (!url) return null;

  const ttml = await fetchText(url);
  if (!ttml) return null;
  return result("BiniLyrics", parseTtml(unescapeTtml(ttml)));
}

/* ------------------------------------------------------------------ */
/* LyricsPlus — syllable-timed, mirrored                               */
/* ------------------------------------------------------------------ */

const LYRICS_PLUS_MIRRORS = [
  "https://lyricsplus.prjktla.my.id",
  "https://lyricsplus.atomix.one",
  "https://lyricsplus.binimum.org",
  "https://lyricsplus.prjktla.workers.dev",
  "https://lyricsplus-seven.vercel.app",
  "https://lyrics-plus-backend.vercel.app",
];

interface PlusSyllable {
  text?: string | null;
  time?: number | null;
  duration?: number | null;
}
interface PlusLine {
  time?: number | null;
  duration?: number | null;
  text?: string | null;
  syllabus?: PlusSyllable[] | null;
}

function parseLyricsPlusLine(line: PlusLine): LyricLine | null {
  const start = Number(line.time);
  if (!Number.isFinite(start)) return null;

  const runs = (line.syllabus ?? [])
    .map((syllable) => {
      const text = syllable.text;
      const time = Number(syllable.time);
      if (!text || !Number.isFinite(time)) return null;
      return {
        startMs: time,
        endMs: time + (Number(syllable.duration) || 0),
        text: decodeEntities(text),
      };
    })
    .filter((run): run is { startMs: number; endMs: number; text: string } => !!run);

  const words = wordsFromRuns(runs, true);
  if (words.length) {
    return {
      timeMs: Math.min(start, words[0].startMs),
      text: words.map((word) => word.text).join(" "),
      words,
    };
  }

  const text = line.text?.trim();
  if (!text) return null;
  const duration = Number(line.duration);
  return {
    timeMs: start,
    text,
    words: [],
    sungUntilMs: Number.isFinite(duration) && duration > 0 ? start + duration : null,
  };
}

export async function fromLyricsPlus(query: LyricsQuery): Promise<LyricsResult | null> {
  const suffix = `v2/lyrics/get?${qs({
    title: query.title,
    artist: query.artist,
    duration: secondsOf(query) || undefined,
    album: query.album ?? undefined,
    isrc: query.isrc ?? undefined,
  })}`;

  const attempts = LYRICS_PLUS_MIRRORS.map(async (host) => {
    const body = await fetchJson<{ lyrics?: PlusLine[]; data?: { lyrics?: PlusLine[] } }>(`${host}/${suffix}`);
    const rows = body?.lyrics ?? body?.data?.lyrics ?? null;
    if (!rows?.length) return null;
    const lines = rows
      .map(parseLyricsPlusLine)
      .filter((line): line is LyricLine => !!line)
      .sort((a, b) => a.timeMs - b.timeMs);
    return result("LyricsPlus", lines);
  });

  const settled = await Promise.allSettled(attempts);
  for (const entry of settled) {
    if (entry.status === "fulfilled" && entry.value) return entry.value;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* YouTube Music timed lyrics                                         */
/* ------------------------------------------------------------------ */

export async function fromYouTube(
  query: LyricsQuery,
  getYouTube: (videoId: string) => Promise<Array<{ timeMs: number; text: string; sungUntilMs?: number }>>,
): Promise<LyricsResult | null> {
  const candidate = query.videoId ?? query.title;
  if (!/^[A-Za-z0-9_-]{11}$/.test(candidate)) return null;
  const raw = await getYouTube(candidate);
  if (!raw.length) return null;
  const lines: LyricLine[] = raw
    .map((line) => ({
      timeMs: line.timeMs,
      text: line.text,
      words: [],
      sungUntilMs: line.sungUntilMs ?? null,
    }))
    .sort((a, b) => a.timeMs - b.timeMs);
  return result("YouTube Music", lines);
}

/* ------------------------------------------------------------------ */
/* LRCLIB — line-synced fallback                                      */
/* ------------------------------------------------------------------ */

interface LrcLibHit {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  trackName?: string | null;
  artistName?: string | null;
  duration?: number | null;
}

export async function fromLrcLib(query: LyricsQuery): Promise<LyricsResult | null> {
  const hits = await fetchJson<LrcLibHit[]>(
    `https://lrclib.net/api/search?${qs({
      track_name: query.title,
      artist_name: query.artist,
    })}`,
  );
  if (!Array.isArray(hits)) return null;

  const match =
    pickHit(
      hits.map((hit) => ({
        ...hit,
        title: hit.trackName,
        artist: hit.artistName,
      })),
      query.title,
      query.artist,
      (query.durationSeconds ?? 0) * 1000,
    ) ??
    hits.find((hit) => hit.syncedLyrics) ??
    hits[0];

  if (!match) return null;
  if (match.syncedLyrics) {
    const enhanced = parseEnhancedLrc(match.syncedLyrics);
    if (enhanced.length) return result("LRCLIB", enhanced);
    const plain = parsePlainLrc(match.syncedLyrics);
    if (plain.length) return result("LRCLIB", plain);
  }
  if (match.plainLyrics) return result("LRCLIB", parsePlainText(match.plainLyrics));
  return null;
}

/* ------------------------------------------------------------------ */
/* Providers in priority order                                         */
/* ------------------------------------------------------------------ */

export interface Provider {
  id: string;
  /** Word-synced providers are tried before line-synced ones. */
  wordSynced: boolean;
  load: (query: LyricsQuery) => Promise<LyricsResult | null>;
}

export function defaultProviders(
  getYouTube?: (videoId: string) => Promise<Array<{ timeMs: number; text: string; sungUntilMs?: number }>>,
): Provider[] {
  const providers: Provider[] = [
    { id: "lrc.red", wordSynced: true, load: fromLrcRed },
    { id: "BetterLyrics", wordSynced: true, load: fromBetterLyrics },
    { id: "BiniLyrics", wordSynced: true, load: fromBiniLyrics },
    { id: "LyricsPlus", wordSynced: true, load: fromLyricsPlus },
    { id: "LRCLIB", wordSynced: false, load: fromLrcLib },
  ];
  if (getYouTube) {
    providers.splice(4, 0, {
      id: "YouTube Music",
      wordSynced: false,
      load: (query) => fromYouTube(query, getYouTube),
    });
  }
  return providers;
}
