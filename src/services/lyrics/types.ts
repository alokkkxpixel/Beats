/**
 * Word-level lyrics model shared by every provider.
 *
 * The important unit is `LyricWord`, not the line: Apple Music's TTML splits a
 * word into syllables each with its own timing, and the karaoke sweep follows
 * those syllables rather than a linear wipe across the word. `charsSungAt`
 * reproduces that behaviour exactly.
 */
export interface LyricSyllable {
  startMs: number;
  endMs: number;
  /** Character offsets into the parent word's text. */
  startChar: number;
  endChar: number;
}

export interface LyricWord {
  text: string;
  startMs: number;
  endMs: number;
  /** Empty when the word was never split — it is then its own syllable. */
  syllables: LyricSyllable[];
}

export interface LyricLine {
  timeMs: number;
  text: string;
  words: LyricWord[];
  /** The line's own end, where the provider states one (gaps, long lines). */
  sungUntilMs?: number | null;
  /** The answering vocal ("(ooh)") drawn beneath the lead on its own clock. */
  background?: LyricLine | null;
}

export interface LyricsResult {
  lines: LyricLine[];
  source: string;
  wordSynced: boolean;
}

export interface LyricsQuery {
  /** Track title, or the YouTube video id when playing from YouTube. */
  title: string;
  artist: string;
  album?: string | null;
  durationSeconds?: number | null;
  isrc?: string | null;
  /** Set when the track is a YouTube video; enables the YouTube provider. */
  videoId?: string | null;
}

export const isWordSynced = (line: LyricLine): boolean => line.words.length > 0;

export const hasWordTiming = (lines: LyricLine[]): boolean =>
  lines.some((line) => line.words.length > 0);

/**
 * How many of a word's characters have been sung at `positionMs`.
 *
 * Each syllable fills its own characters over its own time; a pause between two
 * syllables rests on the boundary instead of creeping into the next one early.
 */
export function charsSungAt(word: LyricWord, positionMs: number): number {
  const length = word.text.length;
  if (positionMs <= word.startMs) return 0;
  if (positionMs >= word.endMs) return length;

  if (word.syllables.length === 0) {
    const span = Math.max(1, word.endMs - word.startMs);
    return ((positionMs - word.startMs) / span) * length;
  }

  for (const syllable of word.syllables) {
    if (positionMs < syllable.startMs) return syllable.startChar;
    if (positionMs < syllable.endMs) {
      const span = Math.max(1, syllable.endMs - syllable.startMs);
      const through = (positionMs - syllable.startMs) / span;
      return syllable.startChar + through * (syllable.endChar - syllable.startChar);
    }
  }
  return length;
}

/** Fraction (0..1) of the active line that has been sung, for the line sweep. */
export function lineProgress(line: LyricLine, positionMs: number): number {
  const start = line.timeMs;
  const end =
    line.sungUntilMs && line.sungUntilMs > start
      ? line.sungUntilMs
      : line.words.length
        ? line.words[line.words.length - 1].endMs
        : start + 1;
  if (positionMs <= start) return 0;
  if (positionMs >= end) return 1;
  return (positionMs - start) / Math.max(1, end - start);
}

/**
 * Tidies a word's syllables into what `charsSungAt` expects: in order, end to
 * end, covering the whole word. Empty when there is nothing to split.
 */
export function normalizeSyllables(
  parts: LyricSyllable[],
  length: number,
): LyricSyllable[] {
  const usable = parts
    .filter((part) => part.endChar > part.startChar && part.startChar < length)
    .sort((a, b) => a.startChar - b.startChar);
  if (usable.length < 2) return [];
  return usable.map((part, index) => ({
    startMs: part.startMs,
    endMs: Math.max(part.startMs, part.endMs),
    startChar: index === 0 ? 0 : part.startChar,
    endChar: usable[index + 1]?.startChar ?? length,
  }));
}

/** Total duration the lyrics cover, used to size the scroll view. */
export function lyricsDuration(lines: LyricLine[]): number {
  const last = lines[lines.length - 1];
  if (!last) return 0;
  return Math.max(last.sungUntilMs ?? 0, last.words[last.words.length - 1]?.endMs ?? last.timeMs);
}
