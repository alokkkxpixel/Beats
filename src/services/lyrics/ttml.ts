/**
 * Apple Music TTML → word-timed lines.
 *
 * A document is one `<p>` per sung line, each holding one `<span>` per syllable
 * with its own `begin`/`end`:
 *
 * ```xml
 * <p begin="27.395" end="28.960" ttm:agent="v1">
 *   <span begin="27.395" end="27.549">I</span>
 *   <span begin="27.549" end="27.740">been</span>
 * </p>
 * ```
 *
 * Syllables of one word are adjacent spans with no whitespace between them, so
 * whitespace — not the span boundary — is the word separator. That is the whole
 * trick to reading this format.
 *
 * Written with a tiny hand-rolled XML reader instead of a DOM dependency so the
 * same code runs in React Native without a native parser.
 */
import type { LyricLine, LyricSyllable, LyricWord } from "./types";
import { normalizeSyllables } from "./types";

/* ------------------------------------------------------------------ */
/* Minimal XML reader                                                  */
/* ------------------------------------------------------------------ */

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: Array<XmlNode | string>;
}

const SKIPPED_ROLES = new Set(["x-translation", "x-roman"]);
const BACKGROUND_ROLE = "x-bg";

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^>]*>|<\/\s*([\w:.-]+)\s*>|<\s*([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;

const ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseXml(xml: string): XmlNode[] {
  const roots: XmlNode[] = [];
  const stack: XmlNode[] = [];
  let match: RegExpExecArray | null;

  TOKEN.lastIndex = 0;
  while ((match = TOKEN.exec(xml)) !== null) {
    const [, closeName, openName, rawAttrs, selfClose, text] = match;

    if (text !== undefined) {
      if (text.trim().length === 0 && text.indexOf("\n") >= 0) {
        // Keep whitespace-only text: it is a word boundary in TTML.
        if (text.length > 0) appendText(stack, text);
      } else {
        appendText(stack, text);
      }
      continue;
    }

    if (closeName) {
      stack.pop();
      continue;
    }

    if (!openName) continue; // comment / PI / doctype

    const node: XmlNode = { name: openName, attrs: parseAttrs(rawAttrs ?? ""), children: [] };
    if (stack.length) stack[stack.length - 1].children.push(node);
    else roots.push(node);
    if (!selfClose) stack.push(node);
  }

  return roots;
}

function appendText(stack: XmlNode[], text: string): void {
  if (!stack.length) return;
  stack[stack.length - 1].children.push(decodeEntities(text));
}

function parseAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  ATTR.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR.exec(raw)) !== null) {
    const name = match[1];
    const value = match[2] ?? match[3] ?? "";
    attrs[name] = decodeEntities(value);
  }
  return attrs;
}

function textContent(node: XmlNode | string): string {
  if (typeof node === "string") return node;
  return node.children.map(textContent).join("");
}

function attr(node: XmlNode, name: string): string {
  // Namespace prefixes are unreliable in fragments; match the local name too.
  if (node.attrs[name] !== undefined) return node.attrs[name];
  const local = name.includes(":") ? name.slice(name.indexOf(":") + 1) : name;
  if (node.attrs[local] !== undefined) return node.attrs[local];
  for (const key of Object.keys(node.attrs)) {
    if (key.endsWith(`:${local}`)) return node.attrs[key];
  }
  return "";
}

function findNodes(nodes: XmlNode[], name: string, out: XmlNode[] = []): XmlNode[] {
  for (const node of nodes) {
    if (node.name === name) out.push(node);
    const nested = node.children.filter((child): child is XmlNode => typeof child !== "string");
    if (nested.length) findNodes(nested, name, out);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* TTML clock                                                          */
/* ------------------------------------------------------------------ */

/** `27.395`, `1:05.20`, `1:02:03.4`, or a number with `s`/`ms`. Returns ms. */
export function ttmlTime(value: string | null | undefined): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (raw.endsWith("ms")) {
    const ms = Number(raw.slice(0, -2));
    return Number.isFinite(ms) ? Math.round(ms) : null;
  }

  const parts = raw.replace(/s$/, "").split(":");
  if (parts.length > 3) return null;

  let seconds: number | null = null;
  if (parts.length === 1) {
    seconds = Number(parts[0]);
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    seconds = Number.isFinite(m) && Number.isFinite(s) ? m * 60 + s : null;
  } else {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    seconds =
      Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)
        ? h * 3600 + m * 60 + s
        : null;
  }

  return seconds === null ? null : Math.round(seconds * 1000);
}

/* ------------------------------------------------------------------ */
/* Pieces → words                                                      */
/* ------------------------------------------------------------------ */

type Piece =
  | { kind: "text"; text: string }
  | { kind: "timed"; text: string; start: number; end: number };

function hasTimedChild(node: XmlNode): boolean {
  for (const child of node.children) {
    if (typeof child === "string") continue;
    if (attr(child, "begin") !== "") return true;
    if (hasTimedChild(child)) return true;
  }
  return false;
}

function collect(node: XmlNode, out: Piece[], backing: Piece[]): void {
  for (const child of node.children) {
    if (typeof child === "string") {
      if (child.length) out.push({ kind: "text", text: child });
      continue;
    }

    const role = attr(child, "ttm:role") || attr(child, "role");
    if (SKIPPED_ROLES.has(role)) continue;

    const sink = role === BACKGROUND_ROLE ? backing : out;
    const begin = ttmlTime(attr(child, "begin"));
    const end = ttmlTime(attr(child, "end"));

    if (begin !== null && end !== null && !hasTimedChild(child)) {
      sink.push({ kind: "timed", text: textContent(child), start: begin, end });
    } else {
      collect(child, sink, backing);
    }
  }
}

/**
 * Glues syllables back into words. A word ends at the first whitespace after
 * it — whether that whitespace is a text node between two spans or part of a
 * span's own text. Each span's timing stays on the word as a syllable.
 */
function mergeIntoWords(pieces: Piece[]): LyricWord[] {
  const words: LyricWord[] = [];
  let current = "";
  let syllables: LyricSyllable[] = [];
  let start = 0;
  let end = 0;
  let timed = false;

  const flush = () => {
    const text = current.trim();
    if (text.length > 0 && timed) {
      words.push({
        text,
        startMs: start,
        endMs: end,
        syllables: normalizeSyllables(syllables, text.length),
      });
    }
    current = "";
    syllables = [];
    timed = false;
  };

  for (const piece of pieces) {
    if (piece.kind === "text") {
      if (piece.text.trim().length === 0) {
        flush();
      } else if (timed) {
        current += piece.text;
      }
      continue;
    }

    if (piece.text.trim().length === 0) continue;
    if (/^\s/.test(piece.text)) flush();
    if (current.length === 0) start = piece.start;

    const from = current.length;
    current += piece.text.trim();
    syllables.push({
      startMs: piece.start,
      endMs: piece.end,
      startChar: from,
      endChar: current.length,
    });
    end = piece.end;
    timed = true;
    if (/\s$/.test(piece.text)) flush();
  }

  flush();
  return words;
}

/* ------------------------------------------------------------------ */
/* Paragraph → line                                                    */
/* ------------------------------------------------------------------ */

function lineFrom(paragraph: XmlNode): LyricLine | null {
  const pieces: Piece[] = [];
  const backingPieces: Piece[] = [];
  collect(paragraph, pieces, backingPieces);

  const words = mergeIntoWords(pieces);
  const backingWords = mergeIntoWords(backingPieces);
  const background: LyricLine | null = backingWords.length
    ? {
        timeMs: backingWords[0].startMs,
        text: backingWords.map((word) => word.text).join(" "),
        words: backingWords,
      }
    : null;

  if (words.length === 0) {
    // Line-synced TTML: a `<p>` with a stamp and bare text, no spans.
    const text = textContent(paragraph).trim();
    const begin = ttmlTime(attr(paragraph, "begin"));
    if (begin === null || text.length === 0) return null;
    const end = ttmlTime(attr(paragraph, "end"));
    return {
      timeMs: begin,
      text,
      words: [],
      sungUntilMs: end !== null && end > begin ? end : null,
    };
  }

  // Prefer the paragraph's own stamp: Apple sets it a hair before the first
  // syllable on lines that open with a soft consonant, and that lead-in is
  // when the line should appear.
  const begin = ttmlTime(attr(paragraph, "begin")) ?? words[0].startMs;
  return {
    timeMs: Math.min(begin, words[0].startMs),
    text: words.map((word) => word.text).join(" "),
    words,
    background,
  };
}

/** Parse an Apple Music TTML document. Empty array on anything malformed. */
export function parseTtml(xml: string): LyricLine[] {
  try {
    const roots = parseXml(xml);
    const paragraphs = findNodes(roots, "p");
    if (paragraphs.length === 0) return [];

    const lines: LyricLine[] = [];
    for (const paragraph of paragraphs) {
      const line = lineFrom(paragraph);
      if (line) lines.push(line);
    }
    lines.sort((a, b) => a.timeMs - b.timeMs);
    return lines;
  } catch {
    return [];
  }
}

/* ------------------------------------------------------------------ */
/* Entities                                                            */
/* ------------------------------------------------------------------ */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (whole, hex) => fromCodePoint(parseInt(hex, 16), whole))
    .replace(/&#(\d+);/g, (whole, dec) => fromCodePoint(parseInt(dec, 10), whole))
    .replace(/&([a-zA-Z]+);/g, (whole, name) => NAMED_ENTITIES[name] ?? whole);
}

function fromCodePoint(code: number, fallback: string): string {
  if (!Number.isFinite(code)) return fallback;
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}
