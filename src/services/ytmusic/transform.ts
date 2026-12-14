/**
 * Maps raw InnerTube items into the shapes Beats already renders.
 *
 * The important trick is the audio URL: every quality points at the loopback
 * proxy, which resolves the real googlevideo URL on demand. The existing
 * `getPreferredTrackUrl()` / Nitro player / download manager therefore need no
 * changes at all.
 */
import type {
  AlbumDetail,
  AlbumType,
  ArtistType,
  GlobalSearchData,
  GlobalSearchResponse,
  Image,
  ImageQuality,
  NewRelease,
  NewTrending,
  PlaylistDetail,
  RootResponse,
  SearchAlbum,
  SearchArtist,
  SearchPlaylist,
  SearchSong,
  SongArtistDetails,
  SongArtistsMap,
  SongDetail,
  TopPlaylists,
} from "../../../types/jiosaavn";
import { isPlayableKind } from "./types";
import type { YtHeader, YtItem, YtSection } from "./types";

/* ------------------------------------------------------------------ */
/* Proxy audio URLs                                                     */
/* ------------------------------------------------------------------ */

let proxyBase = "";
let proxyToken = "";

export function setYtProxy(base: string, token: string): void {
  proxyBase = base.replace(/\/+$/, "");
  proxyToken = token;
}

export const ytProxyBase = (): string => proxyBase;

/** Stable, non-expiring URL the player and downloader can keep in a queue. */
export function ytAudioUrl(videoId: string, kbps = 256): string {
  if (!proxyBase) {
    // Before the proxy is up, return something clearly unusable rather than a
    // YouTube watch URL (which the player cannot stream).
    return `ytmusic://unavailable/${videoId}`;
  }
  return `${proxyBase}/audio/${videoId}.m4a?kbps=${kbps}&token=${proxyToken}`;
}

// Mirror Beats' own preference ladder so `getPreferredDownloadEntry` picks the
// matching entry; the proxy clamps anything below 64 kbps up to 64.
const AUDIO_QUALITIES = [12, 48, 64, 96, 128, 160, 256];

function downloadEntries(videoId: string): ImageQuality[] {
  return AUDIO_QUALITIES.map((kbps) => ({
    quality: `${kbps}kbps`,
    url: ytAudioUrl(videoId, kbps),
  }));
}

/* ------------------------------------------------------------------ */
/* Images                                                              */
/* ------------------------------------------------------------------ */

export function ytImageQualities(url?: string | null): Image[] {
  if (!url) return [];
  const at = (n: number) =>
    /=w\d+-h\d+/.test(url) ? url.replace(/=w\d+-h\d+/, `=w${n}-h${n}`) : url;
  return [
    { quality: "50x50", url: at(60) },
    { quality: "150x150", url: at(150) },
    { quality: "500x500", url: at(500) },
  ];
}

/** Home shelves want a single string, not a quality list. */
function ytImageString(url?: string | null): string {
  if (!url) return "";
  return /=w\d+-h\d+/.test(url) ? url.replace(/=w\d+-h\d+/, "=w500-h500") : url;
}

/* ------------------------------------------------------------------ */
/* Artists                                                             */
/* ------------------------------------------------------------------ */

function artistDetails(item: YtItem): SongArtistDetails[] {
  return item.artists.map((artist) => ({
    id: artist.id ?? "",
    name: artist.name,
    role: "artist",
    type: "artist",
    image: [],
    url: "",
  }));
}

function artistsMap(item: YtItem): SongArtistsMap {
  const all = artistDetails(item);
  return { primary: all, featured: [], all };
}

function artistNames(item: YtItem): string {
  return item.artists
    .map((artist) => artist.name)
    .filter(Boolean)
    .join(", ");
}

/* ------------------------------------------------------------------ */
/* Song                                                                */
/* ------------------------------------------------------------------ */

export function mapYtSong(item: YtItem): SongDetail {
  const primary = artistNames(item);

  return {
    id: item.id,
    name: item.title,
    type: "song",
    year: item.year ?? null,
    releaseDate: null,
    duration: item.durationSeconds ?? 0,
    label: null,
    explicitContent: false,
    playCount: null,
    language: "",
    hasLyrics: false,
    lyricsId: null,
    primaryArtists: primary || item.subtitle || "Unknown Artist",
    singers: primary || item.subtitle || "Unknown Artist",
    description: "",
    subtitle: primary || item.subtitle || "",
    url: ytAudioUrl(item.id, 256),
    copyright: null,
    album: item.album
      ? { id: item.album.id, name: item.album.name, url: null }
      : undefined,
    artists: artistsMap(item),
    image: ytImageQualities(item.thumbnail),
    downloadUrl: downloadEntries(item.id),
  };
}

/**
 * Accepts anything the UI hands to the player — a full `SongDetail`, a native
 * YouTube card (`{ type, title, thumbnail, artists[] }`) or a thin partial
 * (`{ id, name, image }`) — and returns a playable `SongDetail`.
 *
 * The player, queue sheet and full player read `image` as a quality array and
 * `artists.primary`, so both are always normalized here. Without this, native
 * home items reach the player with a plain string `thumbnail` and the artwork
 * disappears.
 */
export function normalizeSongDetail(track: any): SongDetail {
  if (!track) return track;

  const nativeArtists = Array.isArray(track.artists) ? track.artists : null;
  const isNative =
    !!nativeArtists &&
    (track.thumbnail != null || track.type != null) &&
    !Array.isArray(track.image);

  if (isNative) {
    const album =
      typeof track.album === "string"
        ? { id: null, name: track.album }
        : track.album ?? null;

    return mapYtSong({
      id: track.id,
      kind: track.type ?? "song",
      title: track.title || track.name || "",
      subtitle: track.subtitle ?? null,
      artists: nativeArtists
        .filter((artist: any) => artist?.name)
        .map((artist: any) => ({
          name: artist.name,
          id: artist.id ?? null,
        })),
      album: album
        ? { name: album.name ?? null, id: album.id ?? null }
        : null,
      duration: track.duration ?? null,
      durationSeconds: track.durationSeconds ?? null,
      year: track.year ?? null,
      thumbnail: track.thumbnail ?? null,
      views: track.views ?? null,
      browseId: null,
      params: null,
    });
  }

  const image =
    typeof track.image === "string"
      ? ytImageQualities(track.image)
      : Array.isArray(track.image)
        ? track.image
        : track.thumbnail
          ? ytImageQualities(track.thumbnail)
          : [];

  return {
    ...track,
    name: track.name || track.title || "",
    image,
    primaryArtists:
      track.primaryArtists ||
      track.subtitle ||
      track.artist ||
      "Unknown Artist",
  } as SongDetail;
}

export function mapYtSongToSearchSong(item: YtItem): SearchSong {
  return {
    id: item.id,
    title: item.title,
    image: ytImageQualities(item.thumbnail),
    album: item.album?.name ?? "",
    url: ytAudioUrl(item.id, 256),
    type: "song",
    description: item.subtitle ?? "",
    primaryArtists: artistNames(item),
    singers: artistNames(item),
    language: "",
  };
}

/* ------------------------------------------------------------------ */
/* Album / playlist                                                    */
/* ------------------------------------------------------------------ */

export function mapYtAlbum(
  id: string,
  header: YtHeader,
  tracks: YtItem[],
): AlbumDetail {
  const songs = tracks.filter((item) => isPlayableKind(item.kind)).map(mapYtSong);
  const primary: SongArtistDetails[] = header.artists.map((artist) => ({
    id: artist.id ?? "",
    name: artist.name,
    role: "artist",
    type: "artist",
    image: [],
    url: "",
  }));

  return {
    id,
    name: header.title || "Unknown Album",
    description: header.description ?? "",
    year: header.year,
    type: "album",
    playCount: null,
    language: "",
    explicitContent: false,
    artists: { primary, featured: [], all: primary },
    songCount: header.trackCount ?? songs.length,
    url: `https://music.youtube.com/playlist?list=${id}`,
    image: ytImageQualities(header.thumbnail),
    songs,
  };
}

export function mapYtPlaylist(
  id: string,
  header: YtHeader,
  tracks: YtItem[],
): PlaylistDetail {
  const songs = tracks.filter((item) => isPlayableKind(item.kind)).map(mapYtSong);
  const primary: SongArtistDetails[] = header.artists.map((artist) => ({
    id: artist.id ?? "",
    name: artist.name,
    role: "artist",
    type: "artist",
    image: [],
    url: "",
  }));

  return {
    id,
    name: header.title || "Unknown Playlist",
    description: header.description ?? null,
    year: header.year,
    type: "playlist",
    playCount: null,
    language: "",
    explicitContent: false,
    songCount: header.trackCount ?? songs.length,
    url: `https://music.youtube.com/playlist?list=${id}`,
    image: ytImageQualities(header.thumbnail),
    songs,
    artists: primary,
  };
}

/* ------------------------------------------------------------------ */
/* Artist page                                                         */
/* ------------------------------------------------------------------ */

function emptyHeader(item: YtItem): YtHeader {
  return {
    id: item.browseId ?? item.id,
    title: item.title,
    subtitle: item.subtitle,
    description: null,
    thumbnail: item.thumbnail,
    banner: null,
    artists: item.artists,
    trackCount: null,
    year: item.year,
    monthlyListeners: null,
    subscribers: null,
  };
}

export function mapYtArtist(
  id: string,
  page: {
    header: YtHeader;
    topSongs: YtItem[];
    albums: YtItem[];
    singles: YtItem[];
    playlists: YtItem[];
    similar: YtItem[];
    description: string | null;
  },
): ArtistType {
  const topSongs = page.topSongs
    .filter((item) => isPlayableKind(item.kind))
    .map(mapYtSong);

  const topAlbums = page.albums
    .filter((item) => item.kind === "album")
    .map((item) =>
      mapYtAlbum(item.id, { ...emptyHeader(item), title: item.title }, []),
    );

  const singles = page.singles
    .filter((item) => isPlayableKind(item.kind))
    .map(mapYtSongToSearchSong);

  const playlists = page.playlists
    .filter((item) => item.kind === "playlist")
    .map((item) =>
      mapYtPlaylist(item.id, { ...emptyHeader(item), title: item.title }, []),
    );

  return {
    id,
    artistId: id,
    name: page.header.title || "Unknown Artist",
    subtitle: page.header.subtitle ?? undefined,
    url: `https://music.youtube.com/channel/${id}`,
    type: "artist",
    image: ytImageQualities(page.header.thumbnail),
    followerCount: undefined,
    fanCount: null,
    isVerified: null,
    dominantLanguage: null,
    dominantType: null,
    bio: page.description
      ? [{ text: page.description, title: "About", sequence: 0 }]
      : [],
    dob: null,
    fb: null,
    twitter: null,
    wiki: null,
    availableLanguages: null,
    topSongs: topSongs as any,
    topAlbums: topAlbums as unknown as AlbumType[],
    dedicated_artist_playlist: playlists as unknown as TopPlaylists[],
    featured_artist_playlist: [] as TopPlaylists[],
    singles: singles as any,
    latest_release: [] as TopPlaylists[],
    similarArtists: page.similar.map((item) => ({
      id: item.id,
      name: item.title,
      image: ytImageQualities(item.thumbnail),
      type: "artist",
      url: item.browseId ? `https://music.youtube.com/channel/${item.browseId}` : "",
    })) as any,
  };
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

export function mapSearchSongResponse(items: YtItem[]) {
  const results = items.filter((item) => isPlayableKind(item.kind)).map(mapYtSong);
  return {
    success: true,
    data: { total: results.length, start: 0, results },
  };
}

export function mapSearchAlbumResponse(items: YtItem[]) {
  const results: SearchAlbum[] = items
    .filter((item) => item.kind === "album")
    .map((item) => ({
      id: item.id,
      title: item.title,
      image: ytImageQualities(item.thumbnail),
      artist: item.artists[0]?.name ?? "",
      url: "",
      type: "album",
      description: item.subtitle ?? "",
      year: item.year ?? "",
      language: "",
      songIds: "",
    }));
  return { success: true, data: { total: results.length, start: 0, results } };
}

export function mapSearchArtistResponse(items: YtItem[]) {
  const results: SearchArtist[] = items
    .filter((item) => item.kind === "artist")
    .map((item, index) => ({
      id: item.id,
      title: item.title,
      image: ytImageQualities(item.thumbnail),
      type: "artist",
      description: item.subtitle ?? "",
      position: index + 1,
    }));
  return { success: true, data: { total: results.length, start: 0, results } };
}

export function mapSearchPlaylistResponse(items: YtItem[]) {
  const results: SearchPlaylist[] = items
    .filter((item) => item.kind === "playlist")
    .map((item) => ({
      id: item.id,
      title: item.title,
      image: ytImageQualities(item.thumbnail),
      url: "",
      language: "",
      type: "playlist",
      description: item.subtitle ?? "",
    }));
  return { success: true, data: { total: results.length, start: 0, results } };
}

export function mapGlobalSearch(items: YtItem[]): GlobalSearchResponse {
  const songs = items.filter((item) => isPlayableKind(item.kind));
  const albums = items.filter((item) => item.kind === "album");
  const artists = items.filter((item) => item.kind === "artist");
  const playlists = items.filter((item) => item.kind === "playlist");

  const data: GlobalSearchData = {
    songs: {
      position: 1,
      results: songs.map(mapYtSongToSearchSong),
    },
    albums: {
      position: 2,
      results: mapSearchAlbumResponse(albums).data.results,
    },
    artists: {
      position: 3,
      results: mapSearchArtistResponse(artists).data.results,
    },
    playlists: {
      position: 4,
      results: mapSearchPlaylistResponse(playlists).data.results,
    },
    topQuery: {
      position: 0,
      results: songs.slice(0, 1).map(mapYtSongToSearchSong),
    },
  };

  return { success: true, data };
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

const EMPTY_ARTIST_MAP = { primary: [], featured: [], all: [] };

export function trendingFromItem(item: YtItem, sectionTitle: string | null): NewTrending {
  return {
    id: item.id,
    title: item.title,
    subtitle: item.subtitle ?? sectionTitle ?? "",
    type: item.kind,
    image: ytImageString(item.thumbnail),
    url: item.browseId ?? "",
    more_info: {
      artistMap: {
        primary: item.artists.map((artist) => ({
          id: artist.id ?? "",
          name: artist.name,
        })),
        featured: [],
        all: [],
      },
    },
    explicit_content: "0",
    mini_obj: false,
    language: "",
  };
}

function playlistFromItem(item: YtItem): TopPlaylists {
  return {
    id: item.id,
    title: item.title,
    subtitle: item.subtitle ?? "",
    type: item.kind,
    image: ytImageString(item.thumbnail),
    url: item.browseId ?? "",
    more_info: { artistMap: EMPTY_ARTIST_MAP },
    explicit_content: "0",
    mini_obj: false,
    language: "",
  };
}

function releaseFromItem(item: YtItem): NewRelease {
  return {
    id: item.id,
    title: item.title,
    subtitle: item.subtitle ?? "",
    type: item.kind,
    image: ytImageString(item.thumbnail),
    url: item.browseId ?? "",
    play_count: "",
    more_info: {
      artistMap: {
        primary: item.artists.map((artist) => ({
          id: artist.id ?? "",
          name: artist.name,
        })),
        featured: [],
        all: [],
      },
    },
    explicit_content: "0",
    mini_obj: false,
    language: "",
  };
}

export function mapHome(sections: YtSection[], filters: string[]): RootResponse {
  const songs: SongDetail[] = [];
  const nonSongs: Array<{ item: YtItem; sectionTitle: string | null }> = [];

  for (const section of sections) {
    for (const item of section.items) {
      if (isPlayableKind(item.kind)) {
        songs.push(mapYtSong(item));
      } else {
        nonSongs.push({ item, sectionTitle: section.title });
      }
    }
  }

  const trending = nonSongs.map(({ item, sectionTitle }) =>
    trendingFromItem(item, sectionTitle),
  );
  const newReleases = nonSongs
    .filter(({ item }) => item.kind === "album")
    .map(({ item }) => releaseFromItem(item));
  const playlists = nonSongs
    .filter(({ item }) => item.kind !== "album")
    .map(({ item }) => playlistFromItem(item));

  return {
    newtrending: trending,
    topPlaylists: playlists,
    newreleases: newReleases,
    raw_new_releases: newReleases,
    quick_picks: songs,
    "promo:vx:data:68": { title: "", subtitle: "", data: [] },
    "promo:vx:data:209": { title: "", subtitle: "", data: [] },
    "promo:vx:data:76": [],
    "promo:vx:data:185": { title: "", subtitle: "", data: [] },
    "promo:vx:data:69": { title: "", subtitle: "", data: [] },
    "promo:vx:data:107": { title: "", subtitle: "", data: [] },
    "promo:vx:data:113": { title: "", subtitle: "", data: [] },
    radio: [],
    artist_recos: { title: "", data: [] } as RootResponse["artist_recos"],
    city_mod: { title: "", subtitle: "", data: [] },
    charts: [],
    modules: {} as RootResponse["modules"],
  };
}

/** YouTube-only home extras the stock UI does not know about. */
export function ytHomeSections(sections: YtSection[]): YtSection[] {
  return sections.filter((section) => section.items.length > 0);
}
