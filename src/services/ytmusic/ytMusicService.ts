/**
 * YouTube Music data source for Beats.
 *
 * Unlike the reference kit's HTTP proxy, this talks straight to the local
 * native module (`modules/yt-music`). The native side owns two things only:
 *
 *   - signed InnerTube POSTs (`SAPISIDHASH` + real session cookies), and
 *   - stream extraction through InnerTubeX.
 *
 * Parsing and this mapping layer live in TypeScript, so a YouTube layout change
 * ships as an OTA update rather than a new APK.
 *
 * Audio never leaves the device directly: `mapYtSong` points every download
 * quality at the loopback proxy (`http://127.0.0.1:<port>/audio/<id>`), which
 * resolves the real googlevideo URL on demand. That keeps the existing Nitro
 * player, download manager and `getPreferredTrackUrl()` unchanged.
 */
import type {
  AlbumDetail,
  ArtistType,
  GlobalSearchResponse,
  PlaylistDetail,
  RootResponse,
  SearchSongsResponse,
  SongDetail,
} from "../../../types/jiosaavn";
import { YtMusicNative, ytMusicNativeAvailable } from "../../../modules/yt-music";
import {
  collect,
  homeContinuationToken,
  parseArtist,
  parseCollection,
  parseHome,
  parseLyrics,
  parseNext,
  parsePanel,
  parsePlayer,
  parseSections,
  parseSongsFromSearch,
  textOf,
} from "./parse";
import {
  mapGlobalSearch,
  mapHome,
  mapSearchAlbumResponse,
  mapSearchArtistResponse,
  mapSearchPlaylistResponse,
  mapSearchSongResponse,
  mapYtAlbum,
  mapYtArtist,
  mapYtPlaylist,
  mapYtSong,
  mapYtSongToSearchSong,
  setYtProxy,
  ytAudioUrl,
} from "./transform";
import {
  toYtAlbum,
  toYtArtist,
  toYtHome,
  toYtPlaylist,
  toYtSearch,
  toYtSong,
  toYtUpNext,
} from "./native";
import { isPlayableKind } from "./types";
import type {
  YtAlbumResponse,
  YtArtistResponse,
  YtHomeResponse,
  YtItem,
  YtLyricLine,
  YtPlaylistResponse,
  YtSearchResponse,
  YtSong,
  YtUpNextResponse,
} from "./types";

/** The native YouTube home payload plus the legacy row views screens may use. */
export type YtHomeViewResponse = YtHomeResponse & RootResponse;

/** YouTube video ids are 11 chars; JioSaavn ids are not. */
export const isYtVideoId = (id?: string | null) =>
  !!id && /^[A-Za-z0-9_-]{11}$/.test(id);

export const ytMusicAvailable = () => ytMusicNativeAvailable;

/* ------------------------------------------------------------------ */
/* Proxy bootstrap                                                     */
/* ------------------------------------------------------------------ */

let proxyReady: Promise<void> | null = null;

/**
 * Pull the loopback base/token out of the native module once and register it
 * with the transform layer. Safe to call from anywhere; it is idempotent.
 */
export function ensureYtProxy(): Promise<void> {
  if (proxyReady) return proxyReady;
  proxyReady = (async () => {
    if (!ytMusicNativeAvailable) return;
    const info = await YtMusicNative.proxyInfo();
    setYtProxy(info.base, info.token);
    await YtMusicNative.bootstrap().catch(() => undefined);
  })().catch((error) => {
    proxyReady = null;
    throw error;
  });
  return proxyReady;
}

/* ------------------------------------------------------------------ */
/* Freshness                                                           */
/* ------------------------------------------------------------------ */

/**
 * Beats is online-first: no catalogue response is cached in memory. Keeping the
 * wrapper means call sites stay unchanged while every app open / pull-to-refresh
 * hits YouTube Music again.
 */
async function cached<T>(
  _key: string,
  _ttlMs: number,
  load: () => Promise<T>,
): Promise<T> {
  return load();
}

export function clearYtCache(): void {
  // Nothing is cached; kept so existing callers keep compiling.
}

/* ------------------------------------------------------------------ */
/* InnerTube helpers                                                   */
/* ------------------------------------------------------------------ */

async function request(
  endpoint: string,
  body: Record<string, unknown>,
  client: "WEB_REMIX" | "ANDROID_MUSIC" | "WEB" = "WEB_REMIX",
): Promise<any> {
  await ensureYtProxy();
  return YtMusicNative.request(endpoint, body, client);
}

async function searchItems(query: string): Promise<YtItem[]> {
  return cached(`search:${query}`, 1000 * 60 * 10, async () => {
    const json = await request("search", { query });
    const items = parseSongsFromSearch(json);
    return items;
  });
}

async function browse(browseId: string, params?: string | null): Promise<any> {
  return request("browse", params ? { browseId, params } : { browseId });
}

/**
 * Aggregate the home feed. InnerTube returns ~3 shelves per page and the rest
 * behind continuations, so follow them to return the full feed (`response.json`
 * shows nine sections for the default Indian home).
 */
async function loadHome(maxPages = 8): Promise<ReturnType<typeof parseHome>> {
  const json = await browse("FEmusic_home");
  const first = parseHome(json);
  const sections = [...first.sections];

  let token = first.continuation;
  const seen = new Set<string>();

  for (let page = 1; token && page < maxPages; page += 1) {
    if (seen.has(token)) break;
    seen.add(token);
    try {
      const next = await request("browse", { continuation: token });
      sections.push(...parseSections(next));
      token = homeContinuationToken(next);
    } catch {
      break;
    }
  }

  // Continuations occasionally repeat a shelf; keep the first occurrence.
  const unique: typeof sections = [];
  const keys = new Set<string>();
  for (const section of sections) {
    const key = `${section.title ?? ""}|${section.items.map((item) => item.id).join(",")}`;
    if (keys.has(key)) continue;
    keys.add(key);
    unique.push(section);
  }

  return { sections: unique, filters: first.filters, continuation: token };
}

/* ------------------------------------------------------------------ */
/* Service                                                             */
/* ------------------------------------------------------------------ */

export const ytMusicService = {
  /** Health check for the settings screen. */
  ping: async (): Promise<boolean> => {
    try {
      await ensureYtProxy();
      return ytMusicAvailable();
    } catch {
      return false;
    }
  },

  /**
   * The YouTube Music home feed in its native shape: ordered sections with
   * their real titles and every item's full metadata (see `response.json`).
   */
  getHome: async (filter: string | null = null): Promise<YtHomeResponse> => {
    try {
      const home = await loadHome();
      return toYtHome(home, filter);
    } catch (error) {
      console.error("YT home failed:", error);
      return { ok: false, filter, filters: [], sectionCount: 0, sections: [] };
    }
  },

  /**
   * Native home + the legacy row aliases (`quick_picks`, `newtrending`, …)
   * that older screens still read. The native `sections` field is the source
   * of truth and is what the home screen renders.
   */
  getHomePreviews: async (): Promise<YtHomeViewResponse> => {
    try {
      const home = await loadHome();
      return { ...mapHome(home.sections, home.filters), ...toYtHome(home) };
    } catch (error) {
      console.error("YT home failed:", error);
      const empty = { sections: [], filters: [], continuation: null };
      return { ...mapHome([], []), ...toYtHome(empty) };
    }
  },

  /** Mood/genre chips ("Find your mood"). */
  getMoods: async (): Promise<string[]> => {
    try {
      return (await loadHome(1)).filters;
    } catch {
      return [];
    }
  },

  /**
   * Search in the native YouTube Music shape: `{ ok, query, type, results }`
   * with full song/album/artist/playlist objects.
   */
  search: async (
    query: string,
    type: "song" | "album" | "artist" | "playlist" = "song",
    limit = 20,
  ): Promise<YtSearchResponse> => {
    try {
      const items = await searchItems(query);
      const wanted = items.filter((item) => item.kind === type);
      return toYtSearch(query, type, wanted.length ? wanted : items, limit);
    } catch (error) {
      console.error("YT search failed:", error);
      return { ok: false, query, type, results: [] };
    }
  },

  /** Album page in the native `{ ok, album: { …, tracks } }` shape. */
  getAlbum: async (id: string): Promise<YtAlbumResponse> => {
    try {
      const json = await browse(id);
      return toYtAlbum(id, parseCollection(json, id));
    } catch (error) {
      console.error("YT getAlbum failed:", error);
      return {
        ok: false,
        album: { id, title: null, artists: null, year: null, thumbnail: null, tracks: [] },
      };
    }
  },

  /** Playlist page in the native `{ ok, playlist: { …, tracks } }` shape. */
  getPlaylist: async (id: string): Promise<YtPlaylistResponse> => {
    try {
      const browseId = id.startsWith("VL") || id.startsWith("FEmusic_")
        ? id
        : `VL${id}`;
      const json = await browse(browseId);
      return toYtPlaylist(id, parseCollection(json, id));
    } catch (error) {
      console.error("YT getPlaylist failed:", error);
      return {
        ok: false,
        playlist: {
          id,
          title: null,
          author: null,
          thumbnail: null,
          trackCount: 0,
          tracks: [],
        },
      };
    }
  },

  /** Artist page in the native `{ ok, artist: { …, sections } }` shape. */
  getArtist: async (id: string): Promise<YtArtistResponse> => {
    try {
      const json = await browse(id);
      return toYtArtist(id, parseArtist(json, id));
    } catch (error) {
      console.error("YT getArtist failed:", error);
      return {
        ok: false,
        artist: {
          id,
          name: null,
          thumbnail: null,
          description: null,
          monthlyListeners: null,
          subscribers: null,
          sections: [],
        },
      };
    }
  },

  /** Radio / "up next" in the native `{ ok, results }` shape. */
  getUpNext: async (id: string, limit = 25): Promise<YtUpNextResponse> => {
    try {
      const baseBody = {
        videoId: id,
        isAudioOnly: true,
        tunerSettingValue: "AUTOMIX_SETTING_NORMAL",
        enablePersistentPlaylistPanel: true,
      };
      let json = await request("next", baseBody);
      let { queue } = parseNext(json);
      if (queue.length === 0) {
        json = await request("next", { ...baseBody, playlistId: `RDAMVM${id}` });
        queue = parseNext(json).queue;
      }
      return toYtUpNext(id, queue, limit);
    } catch (error) {
      console.error("YT getUpNext failed:", error);
      return { ok: false, videoId: id, playlistId: null, results: [] };
    }
  },

  searchSongs: async (
    query: string,
    page = 0,
    limit = 20,
  ): Promise<SearchSongsResponse> => {
    try {
      const items = await searchItems(query);
      const mapped = mapSearchSongResponse(items).data.results;
      const start = Math.max(0, page) * limit;
      return {
        success: true,
        data: { total: mapped.length, start, results: mapped.slice(start, start + limit) },
      };
    } catch (error) {
      console.error("YT searchSongs failed:", error);
      return { success: false, data: { total: 0, start: 0, results: [] } };
    }
  },

  searchAlbums: async (query: string, page = 0, limit = 20) => {
    try {
      const items = await searchItems(query);
      const mapped = mapSearchAlbumResponse(items).data.results;
      const start = Math.max(0, page) * limit;
      return {
        success: true,
        data: { total: mapped.length, start, results: mapped.slice(start, start + limit) },
      };
    } catch {
      return { success: false, data: { total: 0, start: 0, results: [] } };
    }
  },

  searchArtists: async (query: string, page = 0, limit = 20) => {
    try {
      const items = await searchItems(query);
      const mapped = mapSearchArtistResponse(items).data.results;
      const start = Math.max(0, page) * limit;
      return {
        success: true,
        data: { total: mapped.length, start, results: mapped.slice(start, start + limit) },
      };
    } catch {
      return { success: false, data: { total: 0, start: 0, results: [] } };
    }
  },

  searchPlaylists: async (query: string, page = 0, limit = 20) => {
    try {
      const items = await searchItems(query);
      const mapped = mapSearchPlaylistResponse(items).data.results;
      const start = Math.max(0, page) * limit;
      return {
        success: true,
        data: { total: mapped.length, start, results: mapped.slice(start, start + limit) },
      };
    } catch {
      return { success: false, data: { total: 0, start: 0, results: [] } };
    }
  },

  getGlobalSearch: async (query: string): Promise<GlobalSearchResponse> => {
    try {
      const items = await searchItems(query);
      return mapGlobalSearch(items);
    } catch (error) {
      console.error("YT global search failed:", error);
      return mapGlobalSearch([]);
    }
  },

  getDetailedSearchResults: async (query: string) => {
    try {
      const items = await searchItems(query);
      return {
        songs: items.filter((i) => isPlayableKind(i.kind)).map(mapYtSong),
        albums: mapSearchAlbumResponse(items).data.results,
        artists: mapSearchArtistResponse(items).data.results,
        playlists: mapSearchPlaylistResponse(items).data.results,
      };
    } catch {
      return { songs: [], albums: [], artists: [], playlists: [] };
    }
  },

  getSearchSuggestions: async (query: string) => {
    try {
      const json = await request("music/get_search_suggestions", { input: query });
      const out: Array<{
        id: string;
        title: string;
        subtitle: string;
        type: string;
        image: string;
        url: string;
      }> = [];
      const seen = new Set<string>();
      const push = (text: string) => {
        const title = text.trim();
        if (!title || seen.has(title)) return;
        seen.add(title);
        out.push({
          id: "",
          title,
          subtitle: "",
          type: "song",
          image: "",
          url: "",
        });
      };

      // InnerTube nests suggestions in searchSuggestionsSectionRenderer, but
      // the renderer itself can also appear directly. `collect` handles both.
      for (const renderer of collect(json, "searchSuggestionRenderer")) {
        push(textOf(renderer?.suggestion));
      }
      if (out.length === 0) {
        for (const entry of json?.contents ?? []) {
          push(textOf(entry?.searchSuggestionRenderer?.suggestion));
        }
      }
      return { success: true, data: out };
    } catch (error) {
      console.error("YT suggestions failed:", error);
      return { success: false, data: [] };
    }
  },

  /** Fresh metadata for a track id (used by the player before playback). */
  getSongByIdandLink: async (ids: string, _link?: string) => {
    const id = ids.split(",")[0]?.trim();
    if (!isYtVideoId(id)) return { success: false, data: [] as SongDetail[] };

    try {
      let item: YtItem | null = null;

      // WEB_REMIX is the most reliable client for plain metadata; ANDROID_MUSIC
      // is kept as a fallback for uploads the web client hides. Both need a
      // playback context, otherwise InnerTube can answer 400 INVALID_ARGUMENT.
      for (const client of ["WEB_REMIX", "ANDROID_MUSIC"] as const) {
        try {
          const json = await request(
            "player",
            {
              videoId: id,
              playbackContext: {
                contentPlaybackContext: {
                  html5Preference: "HTML5_PREF_WANTS",
                },
              },
              contentCheckOk: true,
              racyCheckOk: true,
            },
            client,
          );
          item = parsePlayer(json);
          if (item) break;
        } catch {
          // Try the next client.
        }
      }

      // `player` can omit videoDetails for region-locked uploads. `next` still
      // carries the current row with title, artists and artwork.
      if (!item) {
        const json = await request("next", { videoId: id, isAudioOnly: true });
        item =
          parseNext(json).queue.find((entry) => entry.id === id) ??
          parsePanel(
            collect(json, "playlistPanelVideoRenderer").find(
              (renderer) => renderer?.videoId === id,
            ),
          );
      }

      if (!item) return { success: false, data: [] as SongDetail[] };
      return { success: true, data: [mapYtSong(item)] };
    } catch (error) {
      console.error("YT getSongById failed:", error);
      return { success: false, data: [] as SongDetail[] };
    }
  },

  getAlbumById: async (id: string): Promise<{ success: boolean; data: AlbumDetail }> => {
    try {
      const json = await browse(id);
      const collection = parseCollection(json, id);
      return { success: true, data: mapYtAlbum(id, collection.header, collection.tracks) };
    } catch (error) {
      console.error("YT getAlbumById failed:", error);
      return { success: false, data: mapYtAlbum(id, emptyHeader(id), []) };
    }
  },

  /** Alias used by `useAlbumInfinite` / `SaavnService.getAlbumDetails`. */
  getAlbumDetails: async (
    id: string | null,
    _url?: string | null,
    page = 0,
    limit = 0,
  ) => {
    const result = await ytMusicService.getAlbumById(id ?? "");
    const songs = result.data.songs;
    if (limit <= 0) return result.data;
    const start = Math.max(0, page) * limit;
    return { ...result.data, songs: songs.slice(start, start + limit) };
  },

  getPlaylistById: async (
    id: string,
  ): Promise<{ success: boolean; data: PlaylistDetail }> => {
    try {
      // For playlists InnerTube wants the "VL" prefix on the browse id, except
      // for the auto-generated library shelves (`FEmusic_liked_videos`,
      // `FEmusic_history`, …) which are addressed directly.
      const browseId = id.startsWith("VL") || id.startsWith("FEmusic_")
        ? id
        : `VL${id}`;
      const json = await browse(browseId);
      const collection = parseCollection(json, id);
      return { success: true, data: mapYtPlaylist(id, collection.header, collection.tracks) };
    } catch (error) {
      console.error("YT getPlaylistById failed:", error);
      return { success: false, data: mapYtPlaylist(id, emptyHeader(id), []) };
    }
  },

  /** Alias used by `usePlaylistInfinite` / `SaavnService.getPlaylistDetails`. */
  getPlaylistDetails: async (
    id: string | null,
    _url?: string | null,
    page = 0,
    limit = 0,
  ) => {
    const result = await ytMusicService.getPlaylistById(id ?? "");
    const songs = result.data.songs;
    if (limit <= 0) return result.data;
    const start = Math.max(0, page) * limit;
    return { ...result.data, songs: songs.slice(start, start + limit) };
  },

  getArtistDetails: async (
    id: string | null,
    _url?: string | null,
    _type = "artist",
    page = 0,
  ): Promise<ArtistType | null> => {
    if (!id) return null;
    try {
      const json = await browse(id);
      const artist = mapYtArtist(id, parseArtist(json, id));
      if (page <= 0) return artist;
      // The artist browse response is not paged; return an empty page so the
      // infinite query stops instead of refetching the same list forever.
      return { ...artist, topSongs: [], topAlbums: [] } as ArtistType;
    } catch (error) {
      console.error("YT getArtistDetails failed:", error);
      return null;
    }
  },

  /** Radio / "up next" for a track — autoplay and suggestions. */
  getSuggestedSongs: async (id: string, limit = 25) => {
    if (!isYtVideoId(id)) return { success: false, data: [] as SongDetail[] };
    try {
      const baseBody = {
        videoId: id,
        isAudioOnly: true,
        tunerSettingValue: "AUTOMIX_SETTING_NORMAL",
        enablePersistentPlaylistPanel: true,
      };
      // Asking for the radio playlist directly returns the full ~50 track
      // panel. A bare `videoId` request only returns the current row.
      let json = await request("next", {
        ...baseBody,
        playlistId: `RDAMVM${id}`,
      });
      let { queue } = parseNext(json);
      if (queue.length <= 1) {
        json = await request("next", baseBody);
        queue = parseNext(json).queue;
      }
      const results = queue
        .filter((item) => item.id !== id)
        .slice(0, limit)
        .map(mapYtSong);
      return { success: true, data: results };
    } catch (error) {
      console.error("YT getSuggestedSongs failed:", error);
      return { success: false, data: [] as SongDetail[] };
    }
  },

  /**
   * The signed-in account's library shelves: playlists, albums, artists and
   * subscriptions. Requires a session; an anonymous call returns [].
   */
  getLibrary: async (): Promise<Array<{ title: string | null; items: YtItem[] }>> => {
    try {
      const json = await cached("library", 1000 * 60 * 5, () =>
        browse("FEmusic_library_landing"),
      );
      return parseSections(json).map((section) => ({
        title: section.title,
        items: section.items,
      }));
    } catch (error) {
      console.error("YT library failed:", error);
      return [];
    }
  },

  /** Liked Music (`FEmusic_liked_videos`). */
  getLikedSongs: async (): Promise<SongDetail[]> => {
    try {
      const json = await cached("liked", 1000 * 60 * 5, () =>
        browse("FEmusic_liked_videos"),
      );
      return parseCollection(json, "FEmusic_liked_videos")
        .tracks.filter((item) => isPlayableKind(item.kind))
        .map(mapYtSong);
    } catch (error) {
      console.error("YT liked songs failed:", error);
      return [];
    }
  },

  /** Recently played (`FEmusic_history`). */
  getHistory: async (): Promise<SongDetail[]> => {
    try {
      const json = await cached("history", 1000 * 60 * 5, () =>
        browse("FEmusic_history"),
      );
      const seen = new Set<string>();
      return parseCollection(json, "FEmusic_history")
        .tracks.filter((item) => {
          if (!isPlayableKind(item.kind) || seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        })
        .map(mapYtSong);
    } catch (error) {
      console.error("YT history failed:", error);
      return [];
    }
  },

  /** Timed lyrics: YouTube's own track lyrics, then plain description shelf. */
  getLyrics: async (videoId: string): Promise<YtLyricLine[]> => {
    if (!isYtVideoId(videoId)) return [];
    try {
      const next = await request("next", { videoId });
      const { lyricsEndpoint } = parseNext(next);
      if (!lyricsEndpoint) return [];
      // Lyrics need the mobile client to return `timedLyricsData`.
      const json = await request(
        "browse",
        lyricsEndpoint.params
          ? { browseId: lyricsEndpoint.browseId, params: lyricsEndpoint.params }
          : { browseId: lyricsEndpoint.browseId },
        "ANDROID_MUSIC",
      );
      return parseLyrics(json);
    } catch (error) {
      console.error("YT lyrics failed:", error);
      return [];
    }
  },

  /** Stable proxy URL, if something needs it directly. */
  getStreamUrl: (id: string, kbps = 256) => ytAudioUrl(id, kbps),

  getSearchSongShape: mapYtSongToSearchSong,
};

function emptyHeader(id: string) {
  return {
    id,
    title: "",
    subtitle: null,
    description: null,
    thumbnail: null,
    banner: null,
    artists: [],
    trackCount: null,
    year: null,
    monthlyListeners: null,
    subscribers: null,
  };
}

export default ytMusicService;
