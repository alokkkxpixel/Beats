/**
 * LRC readers.
 *
 * Two shapes matter:
 *
 *  - plain LRC — one timestamp per line, whole-line highlight only;
 *  - enhanced / "A2" LRC — a stamp in front of every word:
 *
 *    ```
 *    [00:27.39]<00:27.39>I <00:27.54>been <00:27.74>tryna <00:28.07>call
 *    ```
 *
 *    Only starts are written down, so each word runs until the next starts.
 *    This is what Musixmatch rich-sync and SimpMusic serve.
 */
import type { LyricLine, LyricWord } from "./types";
import { decodeEntities } from "./ttml";
import { normalizeSyllables } from "./types";

const LINE = /^\[(\d{1,3}):(\d{2})[.:](\d{2,3})](.*)$/;
const WORD = /<(\d{1,3}):(\d{2})[.:](\d{2,3})>([^<]*)/g;
const TAIL_MS = 800;

interface Run {
  startMs: number;
  endMs: number;
  text: string;
}

function stamp(minutes: string, seconds: string, fraction: string): number {
  // Two digits mean centiseconds, three mean milliseconds.
  const fractionMs = fraction.length === 3 ? Number(fraction) : Number(fraction) * 10;
  return Number(minutes) * 60_000 + Number(seconds) * 1_000 + fractionMs;
}

/** Glue timed runs back into words; whitespace is the only word boundary. */
export function wordsFromRuns(runs: Run[], spacingIsExplicit = false): LyricWord[] {
  const words: LyricWord[] = [];
  let text = "";
  let syllables: Array<{ startMs: number; endMs: number; startChar: number; endChar: number }> = [];
  let start = 0;
  let end = 0;
  let timed = false;

  const flush = () => {
    const trimmed = text.trim();
    if (trimmed.length > 0 && timed) {
      words.push({
        text: trimmed,
        startMs: start,
        endMs: end,
        syllables: normalizeSyllables(syllables, trimmed.length),
      });
    }
    text = "";
    syllables = [];
    timed = false;
  };

  for (const run of runs) {
    const raw = decodeEntities(run.text);
    if (raw.length === 0) continue;

    const leading = /^\s/.test(raw);
    const trailing = /\s$/.test(raw);
    const body = raw.trim();
    if (body.length === 0) {
      flush();
      continue;
    }

    if (leading || (spacingIsExplicit && body !== raw)) flush();
    if (text.length === 0) start = run.startMs;

    const from = text.length;
    text += body;
    syllables.push({
      startMs: run.startMs,
      endMs: Math.max(run.startMs, run.endMs),
      startChar: from,
      endChar: text.length,
    });
    end = Math.max(run.startMs, run.endMs);
    timed = true;

    if (trailing) flush();
  }

  flush();
  return words;
}

/**
 * Parse enhanced LRC. Returns `[]` when the file carries no word stamps, so the
 * caller can fall back to the plain reader.
 */
export function parseEnhancedLrc(raw: string): LyricLine[] {
  const rows: Array<{ timeMs: number; words: RegExpMatchArray[]; plain: string }> = [];

  for (const source of raw.split(/\r?\n/)) {
    const match = LINE.exec(source.trim());
    if (!match) continue;
    WORD.lastIndex = 0;
    const words = Array.from(match[4].matchAll(WORD));
    rows.push({
      timeMs: stamp(match[1], match[2], match[3]),
      words,
      plain: match[4].trim(),
    });
  }

  rows.sort((a, b) => a.timeMs - b.timeMs);
  if (!rows.some((row) => row.words.length > 0)) return [];

  const lines: LyricLine[] = [];
  rows.forEach((row, index) => {
    if (row.words.length === 0) {
      const text = decodeEntities(row.plain);
      if (text.length > 0) lines.push({ timeMs: row.timeMs, text, words: [] });
      return;
    }

    const lineEnd =
      rows[index + 1]?.timeMs ??
      stamp(row.words[row.words.length - 1][1], row.words[row.words.length - 1][2], row.words[row.words.length - 1][3]) +
        TAIL_MS;

    const runs: Run[] = row.words.map((word, i) => {
      const wordStart = stamp(word[1], word[2], word[3]);
      const next = row.words[i + 1];
      const wordEnd = next ? stamp(next[1], next[2], next[3]) : lineEnd;
      return { startMs: wordStart, endMs: wordEnd, text: word[4] };
    });

    const words = wordsFromRuns(runs);
    if (words.length === 0) return;

    lines.push({
      timeMs: Math.min(row.timeMs, words[0].startMs),
      text: words.map((word) => word.text).join(" "),
      words,
    });
  });

  return lines;
}

/** Plain LRC → line-synced lines. Also tolerates multiple stamps per line. */
export function parsePlainLrc(raw: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const multiple = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{2,3})])+)(.*)$/;
  const single = /\[(\d{1,3}):(\d{2})(?:[.:](\d{2,3}))?]/g;

  for (const source of raw.split(/\r?\n/)) {
    const row = multiple.exec(source.trim());
    if (!row) continue;
    const text = decodeEntities(row[2].trim());
    if (!text) continue;

    single.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = single.exec(row[1])) !== null) {
      const fraction = match[3] ?? "00";
      lines.push({ timeMs: stamp(match[1], match[2], fraction), text, words: [] });
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/** Line-synced fallback for providers that answer with bare text. */
export function parsePlainText(raw: string): LyricLine[] {
  if (/\b(?:lyrics? (?:not found|unavailable)|error)\b/i.test(raw)) return [];
  return raw
    .split(/\r?\n/)
    .map((line) => decodeEntities(line).trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^\[[A-Za-z]+:.*]$/.test(line))
    .map((text) => ({ timeMs: 0, text, words: [] }));
}

/** Auto-detect a provider payload: TTML, karaoke LRC, enhanced LRC, plain. */
export function parseAnyLyrics(raw: string, parseTtml: (xml: string) => LyricLine[]): LyricLine[] {
  const content = unwrap(raw);
  if (!content) return [];

  if (/<tt(?:\s|>)/i.test(content) || /http:\/\/www\.w3\.org\/ns\/ttml/i.test(content)) {
    return parseTtml(content);
  }

  const enhanced = parseEnhancedLrc(content);
  if (enhanced.length > 0) return enhanced;

  const plain = parsePlainLrc(content);
  if (plain.length > 0) return plain;

  return parsePlainText(content);
}

/** Providers sometimes wrap the lyric string in one or two JSON envelopes. */
export function unwrap(raw: string): string | null {
  let value = raw.replace(/\uFEFF/g, "").trim();
  if (!value) return null;

  if (value.startsWith("```")) {
    const lines = value.split(/\r?\n/);
    lines.shift();
    if (lines[lines.length - 1]?.trim() === "```") lines.pop();
    value = lines.join("\n").trim();
  }
  if (!value) return null;

  try {
    const json = JSON.parse(value);
    const extracted = extractContent(json);
    if (extracted && extracted.trim()) return extracted.trim();
  } catch {
    // Not JSON: it is the document itself.
  }
  return value;
}

const CONTENT_KEYS = [
  "ttml",
  "ttmlContent",
  "lyrics",
  "lrc",
  "content",
  "text",
  "plainLyrics",
  "syncedLyrics",
  "line",
  "lines",
  "lyric",
  "data",
  "result",
  "response",
];

function extractContent(value: any): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    try {
      const nested = JSON.parse(trimmed);
      if (nested && typeof nested === "object") return extractContent(nested);
    } catch {
      // plain string
    }
    return trimmed;
  }
  if (Array.isArray(value)) {
    const parts = value.map(extractContent).filter((part): part is string => !!part);
    return parts.length ? parts.join("\n") : null;
  }
  if (typeof value === "object") {
    if (value.isError === true || value.ok === false) return null;
    for (const key of CONTENT_KEYS) {
      if (key in value) {
        const found = extractContent(value[key]);
        if (found) return found;
      }
    }
  }
  return null;
}

/** HTML-unescape a TTML document that a provider JSON-escaped. */
export function unescapeTtml(value: string): string {
  if (!/&lt;tt/i.test(value)) return value;
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
