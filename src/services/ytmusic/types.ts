/** Shapes produced by the raw InnerTube parser. Kept deliberately small. */

export type YtItemKind = "song" | "video" | "album" | "playlist" | "artist" | "episode";

export interface YtArtistRef {
  name: string;
  id: string | null;
}

/**
 * YouTube Music distinguishes uploads (`song`) from music videos (`video`),
 * but both are playable album/playlist tracks. Never filter one out.
 */
export const isPlayableKind = (kind?: string | null): boolean =>
  kind === "song" || kind === "video";

export interface YtItem {
  id: string;
  kind: YtItemKind;
  title: string;
  subtitle: string | null;
  artists: YtArtistRef[];
  album: { name: string | null; id: string | null } | null;
  /** Human readable duration, e.g. `3:42`. */
  duration: string | null;
  durationSeconds: number | null;
  year: string | null;
  thumbnail: string | null;
  views: string | null;
  browseId: string | null;
  params: string | null;
}

export interface YtSection {
  title: string | null;
  /** YouTube's shelf strapline, e.g. "SNUG MUSIC THAT FEELS LIKE A HUG". */
  subtitle: string | null;
  items: YtItem[];
}

export interface YtHome {
  sections: YtSection[];
  filters: string[];
  continuation: string | null;
}

export interface YtHeader {
  id: string | null;
  title: string;
  subtitle: string | null;
  description: string | null;
  /** Square/cover artwork (albums, playlists). */
  thumbnail: string | null;
  /** Wide hero image (artist banner). */
  banner: string | null;
  artists: YtArtistRef[];
  trackCount: number | null;
  year: string | null;
  /** e.g. `648M monthly audience` on artist pages. */
  monthlyListeners: string | null;
  /** e.g. `6.64M` from the subscribe button. */
  subscribers: string | null;
}

export interface YtLyricLine {
  timeMs: number;
  text: string;
  sungUntilMs?: number;
}

export interface YtAccount {
  name: string | null;
  email: string | null;
  handle: string | null;
  avatar: string | null;
  signedIn: boolean;
}

/* ------------------------------------------------------------------ */
/* YouTube Music response shapes                                       */
/* ------------------------------------------------------------------ */
/*
 * These mirror the payloads returned by the `ytmusic-proxy` project exactly
 * (see `response.json`): every endpoint answers with YouTube's own catalogue
 * data — id, type, title, subtitle, artists, album, duration, year, thumbnail
 * and views — instead of flattening it into JioSaavn's structures.
 */

export interface YtSong {
  id: string;
  type: string;
  title: string | null;
  subtitle: string | null;
  artists: YtArtistRef[];
  album: { name: string | null; id: string | null } | null;
  duration: string | null;
  durationSeconds: number | null;
  year: string | number | null;
  thumbnail: string | null;
  views: string | null;
}

export interface YtSectionResponse {
  title: string | null;
  /** Shelf strapline, e.g. "SNUG MUSIC THAT FEELS LIKE A HUG". */
  subtitle: string | null;
  items: YtSong[];
}

export interface YtHomeResponse {
  ok: boolean;
  filter: string | null;
  filters: string[];
  sectionCount: number;
  sections: YtSectionResponse[];
}

export interface YtSearchResponse {
  ok: boolean;
  query: string;
  type: string;
  results: YtSong[];
}

export interface YtAlbumResponse {
  ok: boolean;
  album: {
    id: string;
    title: string | null;
    artists: string | null;
    year: string | null;
    thumbnail: string | null;
    tracks: YtSong[];
  };
}

export interface YtPlaylistResponse {
  ok: boolean;
  playlist: {
    id: string;
    title: string | null;
    author: string | null;
    thumbnail: string | null;
    trackCount: number;
    tracks: YtSong[];
  };
}

export interface YtArtistResponse {
  ok: boolean;
  artist: {
    id: string;
    name: string | null;
    /** Hero banner from `musicImmersiveHeaderRenderer`. */
    thumbnail: string | null;
    description: string | null;
    /** `648M monthly audience` — YouTube's own wording. */
    monthlyListeners: string | null;
    /** `6.64M` from the subscribe button. */
    subscribers: string | null;
    sections: YtSectionResponse[];
  };
}

export interface YtUpNextResponse {
  ok: boolean;
  videoId: string;
  playlistId: string | null;
  results: YtSong[];
}
