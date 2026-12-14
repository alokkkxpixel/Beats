import { isPlayableKind } from "./types";
import type {
  YtAccount,
  YtArtistRef,
  YtHeader,
  YtHome,
  YtItem,
  YtItemKind,
  YtLyricLine,
  YtSection,
} from "./types";

/* ------------------------------------------------------------------ */
/* Generic JSON traversal                                              */
/* ------------------------------------------------------------------ */

export function walk(node: any, visit: (n: any) => void, depth = 0): void {
  if (!node || depth > 40) return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit, depth + 1);
    return;
  }
  if (typeof node !== "object") return;
  visit(node);
  for (const key of Object.keys(node)) walk(node[key], visit, depth + 1);
}

/** Every object stored under `key`, depth-first. */
export function collect(node: any, key: string, out: any[] = [], depth = 0): any[] {
  if (!node || depth > 40) return out;
  if (Array.isArray(node)) {
    for (const child of node) collect(child, key, out, depth + 1);
    return out;
  }
  if (typeof node !== "object") return out;
  if (node[key] && typeof node[key] === "object") out.push(node[key]);
  for (const k of Object.keys(node)) collect(node[k], key, out, depth + 1);
  return out;
}

/** First object stored under `key`, depth-first. */
export function first(node: any, key: string): any | null {
  const found = collect(node, key);
  return found[0] ?? null;
}

/** First array stored under `key` anywhere in the tree. */
export function firstArray(node: any, key: string): any[] | null {
  const found = collect(node, key);
  return Array.isArray(found[0]) ? found[0] : null;
}

/* ------------------------------------------------------------------ */
/* Text / images                                                       */
/* ------------------------------------------------------------------ */

export function textOf(value: any): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textOf).join("");
  if (typeof value === "object") {
    if (Array.isArray(value.runs)) return value.runs.map((r: any) => r?.text ?? "").join("");
    if (typeof value.simpleText === "string") return value.simpleText;
    if (typeof value.text === "string") return value.text;
  }
  return "";
}

export function thumbUrl(node: any, depth = 0): string | null {
  if (!node || depth > 10) return null;
  if (typeof node === "string") return node.startsWith("http") ? node : null;
  if (Array.isArray(node)) {
    for (let i = node.length - 1; i >= 0; i -= 1) {
      const url = thumbUrl(node[i], depth + 1);
      if (url) return url;
    }
    return null;
  }
  if (typeof node !== "object") return null;

  if (Array.isArray(node.thumbnails)) {
    for (let i = node.thumbnails.length - 1; i >= 0; i -= 1) {
      const url = node.thumbnails[i]?.url;
      if (url) return url;
    }
  }
  if (typeof node.url === "string" && node.url.startsWith("http")) return node.url;

  for (const key of [
    "thumbnail",
    "thumbnailRenderer",
    "musicThumbnailRenderer",
    "croppedSquareThumbnailRenderer",
    "image",
  ]) {
    const url = thumbUrl(node[key], depth + 1);
    if (url) return url;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Small parsers                                                       */
/* ------------------------------------------------------------------ */

const ARTIST_BROWSE = /^UC[A-Za-z0-9_-]{22}$/;
const ALBUM_BROWSE = /^MPREb_/;
const PLAYLIST_BROWSE = /^(VL|PL|RD|OLAK5uy_|LL|FEmusic_)/;
const DURATION = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const YEAR = /^(19|20)\d{2}$/;
const VIEWS = /^[\d.,]+\s*[KMB]?\s+(?:views|plays|listens)$/i;

/** `197` → `3:17`. Used where YouTube only gives seconds. */
export function formatDuration(seconds: number | null | undefined): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function parseDuration(value: string | null | undefined): number | null {
  if (!value || !DURATION.test(value.trim())) return null;
  const parts = value.trim().split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

function kindFor(browseId: string | null, videoId: string | null): YtItemKind {
  if (videoId) return "song";
  if (browseId && ALBUM_BROWSE.test(browseId)) return "album";
  if (browseId && ARTIST_BROWSE.test(browseId)) return "artist";
  if (browseId && PLAYLIST_BROWSE.test(browseId)) return "playlist";
  return "song";
}

function artistsFromRuns(runs: any[]): YtArtistRef[] {
  const out: YtArtistRef[] = [];
  for (const run of runs) {
    const id = run?.navigationEndpoint?.browseEndpoint?.browseId;
    const name = (run?.text ?? "").trim();
    if (!name || !id || !ARTIST_BROWSE.test(id)) continue;
    if (!out.some((a) => a.id === id)) out.push({ name, id });
  }
  return out;
}

function albumFromRuns(runs: any[]): { name: string | null; id: string | null } | null {
  for (const run of runs) {
    const id = run?.navigationEndpoint?.browseEndpoint?.browseId;
    if (id && ALBUM_BROWSE.test(id)) {
      return { name: (run?.text ?? "").trim() || null, id };
    }
  }
  return null;
}

function findRunText(runs: any[], pattern: RegExp): string | null {
  for (const run of runs) {
    const text = (run?.text ?? "").trim();
    if (pattern.test(text)) return text;
  }
  return null;
}

function baseItem(partial: Partial<YtItem> & { id: string; title: string }): YtItem {
  return {
    id: partial.id,
    kind: partial.kind ?? "song",
    title: partial.title,
    subtitle: partial.subtitle ?? null,
    artists: partial.artists ?? [],
    album: partial.album ?? null,
    duration: partial.duration ?? null,
    durationSeconds: partial.durationSeconds ?? null,
    year: partial.year ?? null,
    thumbnail: partial.thumbnail ?? null,
    views: partial.views ?? null,
    browseId: partial.browseId ?? null,
    params: partial.params ?? null,
  };
}

/** `musicResponsiveListItemRenderer` — the row used by search, albums, playlists. */
export function parseResponsive(renderer: any): YtItem | null {
  if (!renderer) return null;

  const flex = Array.isArray(renderer.flexColumns) ? renderer.flexColumns : [];
  const titleNode = flex[0]?.musicResponsiveListItemFlexColumnRenderer?.text;
  const subtitleNode = flex[1]?.musicResponsiveListItemFlexColumnRenderer?.text;
  const subtitleRuns: any[] = Array.isArray(subtitleNode?.runs) ? subtitleNode.runs : [];
  const subtitle = textOf(subtitleNode);

  const videoId =
    renderer.playlistItemData?.videoId ||
    renderer.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
    renderer.navigationEndpoint?.watchEndpoint?.videoId ||
    null;

  const browseId =
    renderer.navigationEndpoint?.browseEndpoint?.browseId ||
    subtitleRuns.find((r) => r?.navigationEndpoint?.browseEndpoint?.browseId)?.navigationEndpoint
      ?.browseEndpoint?.browseId ||
    null;

  const title = textOf(titleNode) || textOf(renderer.title);
  if (!title) return null;

  const id = videoId || browseId;
  if (!id) return null;

  // Album/single rows keep the duration in `fixedColumns`, not in the
  // subtitle byline, so look there before giving up on it.
  const fixedRuns: any[] = (Array.isArray(renderer.fixedColumns)
    ? renderer.fixedColumns
    : []
  ).flatMap(
    (column: any) =>
      column?.musicResponsiveListItemFixedColumnRenderer?.text?.runs ?? [],
  );

  const durationText =
    findRunText(subtitleRuns, DURATION) ?? findRunText(fixedRuns, DURATION);
  const year = findRunText(subtitleRuns, YEAR);
  const views = findRunText(subtitleRuns, VIEWS);

  return baseItem({
    id,
    kind: kindFor(browseId, videoId),
    title,
    subtitle: subtitle || null,
    artists: artistsFromRuns(subtitleRuns),
    album: albumFromRuns(subtitleRuns),
    duration: durationText,
    durationSeconds: parseDuration(durationText),
    year,
    views,
    thumbnail: thumbUrl(renderer.thumbnail) || thumbUrl(renderer),
    browseId,
    params: renderer.navigationEndpoint?.browseEndpoint?.params ?? null,
  });
}

/** `musicTwoRowItemRenderer` — the cards used by home and artist shelves. */
export function parseTwoRow(renderer: any): YtItem | null {
  if (!renderer) return null;

  const title = textOf(renderer.title);
  if (!title) return null;

  const subtitleRuns: any[] = Array.isArray(renderer.subtitle?.runs) ? renderer.subtitle.runs : [];
  const subtitle = textOf(renderer.subtitle);

  const browseId =
    renderer.navigationEndpoint?.browseEndpoint?.browseId ||
    subtitleRuns.find((r) => r?.navigationEndpoint?.browseEndpoint?.browseId)?.navigationEndpoint
      ?.browseEndpoint?.browseId ||
    null;

  const videoId =
    renderer.navigationEndpoint?.watchEndpoint?.videoId ||
    renderer.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
      ?.playNavigationEndpoint?.watchEndpoint?.videoId ||
    null;

  const id = videoId || browseId;
  if (!id) return null;

  const durationText = findRunText(subtitleRuns, DURATION);
  return baseItem({
    id,
    kind: kindFor(browseId, videoId),
    title,
    subtitle: subtitle || null,
    artists: artistsFromRuns(subtitleRuns),
    album: albumFromRuns(subtitleRuns),
    duration: durationText,
    durationSeconds: parseDuration(durationText),
    year: findRunText(subtitleRuns, YEAR),
    views: findRunText(subtitleRuns, VIEWS),
    thumbnail:
      thumbUrl(renderer.thumbnailRenderer) ||
      thumbUrl(renderer.thumbnail) ||
      thumbUrl(renderer),
    browseId,
    params: renderer.navigationEndpoint?.browseEndpoint?.params ?? null,
  });
}

/** `musicCardShelfRenderer` — the top result card above search results. */
export function parseCard(renderer: any): YtItem | null {
  if (!renderer) return null;

  const title = textOf(renderer.title);
  const browseId =
    renderer.onTap?.browseEndpoint?.browseId ||
    renderer.navigationEndpoint?.browseEndpoint?.browseId ||
    null;
  const videoId =
    renderer.onTap?.watchEndpoint?.videoId ||
    renderer.navigationEndpoint?.watchEndpoint?.videoId ||
    null;

  if (title && (browseId || videoId)) {
    return baseItem({
      id: videoId || browseId!,
      kind: kindFor(browseId, videoId),
      title,
      subtitle: textOf(renderer.subtitle) || null,
      artists: artistsFromRuns(renderer.subtitle?.runs ?? []),
      thumbnail: thumbUrl(renderer.thumbnail) || thumbUrl(renderer),
      browseId,
    });
  }

  const row = (renderer.contents ?? [])
    .map((entry: any) => entry?.musicResponsiveListItemRenderer)
    .find(Boolean);
  return row ? parseResponsive(row) : null;
}

/** `playlistPanelVideoRenderer` — the up-next queue. */
export function parsePanel(renderer: any): YtItem | null {
  if (!renderer?.videoId) return null;
  const title = textOf(renderer.title);
  if (!title) return null;

  const bylineNode = renderer.longBylineText ?? renderer.shortBylineText;
  const bylineRuns: any[] = Array.isArray(bylineNode?.runs) ? bylineNode.runs : [];
  const durationText = textOf(renderer.lengthText) || null;

  return baseItem({
    id: renderer.videoId,
    kind: "song",
    title,
    subtitle: textOf(bylineNode) || null,
    artists: artistsFromRuns(bylineRuns),
    duration: durationText,
    durationSeconds: parseDuration(durationText),
    views: findRunText(bylineRuns, VIEWS),
    thumbnail: thumbUrl(renderer.thumbnail) || thumbUrl(renderer),
  });
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

export function parseSection(container: any): YtSection | null {
  if (!container) return null;

  const source =
    container.musicCarouselShelfRenderer ??
    container.musicShelfRenderer ??
    container.musicImmersiveCarouselShelfRenderer ??
    container.musicGridRenderer ??
    null;
  if (!source) return null;

  const title =
    textOf(source.header?.musicCarouselShelfBasicHeaderRenderer?.title) ||
    textOf(source.header?.musicBasicHeaderRenderer?.title) ||
    textOf(source.header?.musicImmersiveCarouselShelfBasicHeaderRenderer?.title) ||
    textOf(source.title) ||
    null;

  // YouTube shows a strapline under some shelf titles ("SNUG MUSIC THAT FEELS
  // LIKE A HUG", "THE HITS OF 2026", …). Keep it so the UI renders the real
  // shelf subtitle instead of an invented one. Layouts differ between signed-in
  // and anonymous feeds, so also search the header tree for the first
  // `strapline`/`subtitle` node.
  const header = source.header ?? {};
  let subtitle =
    textOf(header?.musicCarouselShelfBasicHeaderRenderer?.strapline) ||
    textOf(first(header, "strapline")) ||
    textOf(first(header, "subtitle")) ||
    textOf(source.subtitle) ||
    null;

  // Some signed-in feeds omit `strapline` from the header tree but still put
  // the same text in the header's accessibility label (`"STRAPLINE Title"`).
  if (!subtitle && title) {
    const a11y = first(header, "accessibilityData");
    const label = String(
      a11y?.accessibilityData?.label ?? a11y?.label ?? "",
    ).trim();
    if (label.endsWith(title)) {
      subtitle = label.slice(0, -title.length).trim() || null;
    } else if (label.startsWith(title)) {
      subtitle = label.slice(title.length).trim() || null;
    }
  }

  const contents: any[] =
    source.contents ??
    source.items?.map((entry: any) => entry) ??
    [];

  const items: YtItem[] = [];
  for (const entry of contents) {
    const item =
      (entry?.musicTwoRowItemRenderer && parseTwoRow(entry.musicTwoRowItemRenderer)) ||
      (entry?.musicResponsiveListItemRenderer && parseResponsive(entry.musicResponsiveListItemRenderer)) ||
      (entry?.musicCardShelfRenderer && parseCard(entry.musicCardShelfRenderer)) ||
      null;
    if (item && !items.some((existing) => existing.kind === item.kind && existing.id === item.id)) {
      items.push(item);
    }
  }

  if (items.length === 0) return null;
  return { title, subtitle, items };
}

/** Flatten the section lists of a browse/search response. */
export function browseSectionContainers(json: any): any[] {
  const containers: any[] = [];
  const seen = new Set<any>();

  const addContents = (list: any) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      if (!entry || seen.has(entry)) continue;
      seen.add(entry);
      containers.push(entry);
    }
  };

  for (const list of collect(json, "sectionListRenderer")) addContents(list.contents);
  for (const continuation of collect(json, "sectionListContinuation")) {
    addContents(continuation.contents);
  }
  return containers;
}

export function parseSections(json: any): YtSection[] {
  return browseSectionContainers(json)
    .map(parseSection)
    .filter((section): section is YtSection => !!section && section.items.length > 0);
}

/* ------------------------------------------------------------------ */
/* Header                                                              */
/* ------------------------------------------------------------------ */

export function parseHeader(json: any, fallbackId?: string | null): YtHeader {
  const editable = first(json, "musicEditablePlaylistDetailHeaderRenderer");

  // YouTube has shipped several header layouts. Albums now use
  // `musicResponsiveHeaderRenderer`; playlists use the detail/editable headers;
  // artists use the immersive/visual headers.
  const candidates = [
    first(json, "musicResponsiveHeaderRenderer"),
    first(json, "musicDetailHeaderRenderer"),
    editable?.header?.musicDetailHeaderRenderer,
    editable?.header,
    first(json, "musicImmersiveHeaderRenderer"),
    first(json, "musicVisualHeaderRenderer"),
  ].filter(Boolean) as any[];

  const header: any =
    candidates.find(
      (candidate) => textOf(candidate.title) || thumbUrl(candidate.thumbnail),
    ) ??
    candidates[0] ??
    {};

  const title = textOf(header.title) || textOf(editable?.header?.title) || "";

  // Artists put the hero artwork, audience count and subscriber count in the
  // immersive header. Keep the raw YouTube values instead of reformatting them
  // so the UI can render exactly what YouTube Music shows.
  const immersive = first(json, "musicImmersiveHeaderRenderer") ?? header;
  const subscribeButton =
    immersive?.subscriptionButton?.subscribeButtonRenderer ??
    first(json, "subscribeButtonRenderer");
  const banner = thumbUrl(immersive?.thumbnail) || thumbUrl(header.thumbnail);

  // Artists can live in `subtitle` runs (album), `straplineTextOne` (album
  // header) or the editable playlist header.
  const subtitleRuns: any[] = [
    ...(header.subtitle?.runs ?? []),
    ...(header.straplineTextOne?.runs ?? []),
    ...(editable?.header?.subtitle?.runs ?? []),
  ];

  const secondSubtitle = textOf(header.secondSubtitle);
  const strapline = textOf(header.straplineTextTwo) || textOf(header.straplineTextOne);
  const combinedSubtitle = [
    textOf(header.subtitle),
    strapline,
    secondSubtitle,
  ]
    .filter(Boolean)
    .join(" ");

  const trackMatch = combinedSubtitle.match(/(\d[\d,]*)\s+(?:song|track|video|episode)s?/i);
  const yearMatch = combinedSubtitle.match(/\b(19|20)\d{2}\b/);

  return {
    id: header.navigationEndpoint?.browseEndpoint?.browseId ?? fallbackId ?? null,
    title,
    subtitle: textOf(header.subtitle) || null,
    description:
      textOf(header.description) ||
      textOf(first(json, "musicDescriptionShelfRenderer")?.description) ||
      null,
    thumbnail: thumbUrl(header.thumbnail) || thumbUrl(header),
    banner,
    artists: artistsFromRuns(subtitleRuns),
    trackCount: trackMatch ? Number(trackMatch[1].replace(/,/g, "")) : null,
    year: yearMatch ? yearMatch[0] : null,
    monthlyListeners:
      textOf(immersive?.monthlyListenerCount) ||
      textOf(header.monthlyListenerCount) ||
      null,
    subscribers:
      textOf(subscribeButton?.subscriberCountText) ||
      textOf(subscribeButton?.subscriberCountWithSubscribeText) ||
      null,
  };
}

/* ------------------------------------------------------------------ */
/* Tracks                                                              */
/* ------------------------------------------------------------------ */

export function parseTracks(json: any): YtItem[] {
  const out: YtItem[] = [];
  const seen = new Set<string>();

  const push = (item: YtItem | null) => {
    if (!item) return;
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };

  for (const row of collect(json, "musicResponsiveListItemRenderer")) push(parseResponsive(row));
  for (const row of collect(json, "playlistPanelVideoRenderer")) push(parsePanel(row));

  return out;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

export function parseFilters(json: any): string[] {
  const out: string[] = [];
  const candidates = [
    ...collect(json, "musicChipRenderer"),
    ...collect(json, "chipCloudChipRenderer"),
  ];

  for (const chip of candidates) {
    const text = textOf(chip.text) || textOf(chip.name);
    if (!text) continue;
    if (!out.includes(text)) out.push(text);
  }
  return out;
}

/**
 * A continuation token from any response. InnerTube has used three different
 * encodings over the years, so try them in order of specificity.
 */
export function continuationToken(json: any): string | null {
  for (const node of collect(json, "continuationCommand")) {
    if (typeof node?.token === "string" && node.token) return node.token;
  }
  for (const node of collect(json, "nextContinuationData")) {
    if (typeof node?.continuation === "string" && node.continuation) return node.continuation;
  }
  for (const node of collect(json, "continuationEndpoint")) {
    const token = node?.continuationCommand?.token;
    if (typeof token === "string" && token) return token;
  }
  return null;
}

/**
 * The continuation that loads more *shelves*. A response also contains one
 * continuation per shelf (for "show more"), so prefer the section list.
 */
export function homeContinuationToken(json: any): string | null {
  const lists = [
    ...collect(json, "sectionListRenderer"),
    ...collect(json, "sectionListContinuation"),
  ];
  for (const list of lists) {
    for (const continuation of list?.continuations ?? []) {
      const token = continuationToken(continuation);
      if (token) return token;
    }
  }
  return continuationToken(json);
}

export function parseHome(json: any): YtHome {
  return {
    sections: parseSections(json),
    filters: parseFilters(json),
    continuation: homeContinuationToken(json),
  };
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export function parseSearch(json: any): YtSection[] {
  const sections = parseSections(json);
  if (sections.length > 0) return sections;

  // Some search responses put rows straight into musicShelfContinuation.
  const items = parseTracks(json);
  return items.length > 0 ? [{ title: null, subtitle: null, items }] : [];
}

/**
 * One flat list of results from a search response: the top-result card plus
 * every responsive row. The service splits this by `kind` afterwards, so a
 * single InnerTube call feeds songs, albums, artists and playlists.
 */
export function parseSongsFromSearch(json: any): YtItem[] {
  const out: YtItem[] = [];
  const seen = new Set<string>();

  const push = (item: YtItem | null) => {
    if (!item) return;
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };

  for (const card of collect(json, "musicCardShelfRenderer")) push(parseCard(card));
  for (const row of collect(json, "musicResponsiveListItemRenderer")) {
    push(parseResponsive(row));
  }
  for (const panel of collect(json, "playlistPanelVideoRenderer")) push(parsePanel(panel));

  return out;
}

/* ------------------------------------------------------------------ */
/* Album / playlist / artist                                           */
/* ------------------------------------------------------------------ */

export interface YtCollection {
  header: YtHeader;
  tracks: YtItem[];
  continuation: string | null;
}

export function parseCollection(json: any, fallbackId?: string | null): YtCollection {
  const continuation =
    first(json, "musicPlaylistShelfRenderer")?.continuations?.[0]?.nextContinuationData
      ?.continuation ??
    first(json, "musicShelfRenderer")?.continuations?.[0]?.nextContinuationData
      ?.continuation ??
    null;

  return { header: parseHeader(json, fallbackId), tracks: parseTracks(json), continuation };
}

export interface YtArtistPage {
  header: YtHeader;
  sections: YtSection[];
  topSongs: YtItem[];
  albums: YtItem[];
  singles: YtItem[];
  playlists: YtItem[];
  similar: YtItem[];
  description: string | null;
}

export function parseArtist(json: any, fallbackId?: string | null): YtArtistPage {
  const header = parseHeader(json, fallbackId);
  const sections = parseSections(json);
  const take = (matcher: RegExp) =>
    sections.find((section) => matcher.test(section.title ?? ""))?.items ?? [];

  return {
    header,
    sections,
    topSongs: take(/song/i).filter((item) => isPlayableKind(item.kind)),
    albums: take(/album/i),
    singles: take(/single/i),
    playlists: take(/playlist|featuring/i),
    similar: take(/fans|similar|might also/i),
    description: header.description,
  };
}

/* ------------------------------------------------------------------ */
/* Up next + lyrics                                                    */
/* ------------------------------------------------------------------ */

export interface YtNext {
  queue: YtItem[];
  lyricsEndpoint: { browseId: string; params: string | null } | null;
}

export function parseNext(json: any): YtNext {
  const tabs = collect(json, "tabRenderer");
  const lyricsTab = tabs.find((tab) => {
    const title = textOf(tab.title);
    return /^lyrics$/i.test(title) && (tab.endpoint?.browseEndpoint || tab.browseEndpoint);
  });
  const endpoint = lyricsTab?.endpoint?.browseEndpoint ?? lyricsTab?.browseEndpoint ?? null;

  return {
    queue: collect(json, "playlistPanelVideoRenderer")
      .map(parsePanel)
      .filter((item): item is YtItem => !!item),
    lyricsEndpoint:
      endpoint?.browseId
        ? { browseId: endpoint.browseId, params: endpoint.params ?? null }
        : null,
  };
}

export function parseLyrics(json: any): YtLyricLine[] {
  const timed = firstArray(json, "timedLyricsData") ?? collect(json, "timedLyricsData")[0];
  if (Array.isArray(timed) && timed.length > 0) {
    const lines = timed
      .map((line: any) => {
        const text = String(line?.lyricLine ?? "").trim();
        const cue = line?.cueRange;
        const start = Number(cue?.startTimeMilliseconds);
        const end = Number(cue?.endTimeMilliseconds);
        if (!text || !Number.isFinite(start)) return null;
        return {
          timeMs: start,
          text,
          ...(Number.isFinite(end) ? { sungUntilMs: end } : {}),
        } as YtLyricLine;
      })
      .filter((line): line is YtLyricLine => !!line)
      .sort((a, b) => a.timeMs - b.timeMs);
    if (lines.length > 0) return lines;
  }

  const shelf = first(json, "musicDescriptionShelfRenderer");
  const plain = textOf(shelf?.description);
  if (plain) {
    return plain
      .split("\n")
      .map((text) => text.trim())
      .filter(Boolean)
      .map((text) => ({ timeMs: 0, text }));
  }

  return [];
}

/* ------------------------------------------------------------------ */
/* Account                                                             */
/* ------------------------------------------------------------------ */

export function parseAccountMenu(json: any): YtAccount {
  const header = first(json, "activeAccountHeaderRenderer") ?? {};
  const emailCandidates: string[] = [];

  walk(json, (node) => {
    for (const key of ["text", "simpleText"]) {
      const value = node?.[key];
      if (typeof value === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) {
        emailCandidates.push(value);
      }
    }
  });

  const name = textOf(header.accountName) || null;
  const email = emailCandidates[0] ?? null;
  const handle = textOf(header.channelHandle) || null;
  const avatar = thumbUrl(header.accountPhoto);

  return {
    name,
    email,
    handle,
    avatar,
    signedIn: !!(name || email),
  };
}

/* ------------------------------------------------------------------ */
/* Player metadata                                                     */
/* ------------------------------------------------------------------ */

export function parsePlayer(json: any): YtItem | null {
  const details = json?.videoDetails;
  if (!details?.videoId) return null;

  const micro = json?.microformat?.playerMicroformatRenderer ?? {};
  const publishDate: string | undefined = micro.publishDate;
  const year = publishDate?.slice(0, 4) ?? null;
  const durationSeconds = Number(details.lengthSeconds) || null;
  const viewCount = Number(details.viewCount);

  return baseItem({
    id: details.videoId,
    kind: "song",
    title: details.title ?? "Unknown",
    subtitle: details.author ?? null,
    artists: details.author ? [{ name: details.author, id: null }] : [],
    duration: formatDuration(durationSeconds),
    durationSeconds,
    year,
    views:
      Number.isFinite(viewCount) && viewCount > 0
        ? `${viewCount.toLocaleString("en-US")} views`
        : null,
    thumbnail: thumbUrl(details.thumbnail),
  });
}
