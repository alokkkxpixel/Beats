/**
 * Beats' single music backend: YouTube Music.
 *
 * Every screen already speaks the `jioSaavnService` / `SaavnService` shape, so
 * this module exposes the same methods and forwards them to `ytMusicService`.
 * JioSaavn is intentionally no longer part of the app — there is no source
 * switch and no fallback, so the UI can never mix two catalogues.
 *
 * The native module is required for data + streaming. When it is missing (Expo
 * Go / web), the YT service returns empty results instead of silently falling
 * back to a different provider.
 */
import { getMusicLanguages } from "../lib/storage";
import ytMusicService, {
  isYtVideoId,
  ytMusicAvailable,
} from "./ytmusic/ytMusicService";

export { isYtVideoId, ytMusicAvailable };

export const musicService = {
  /* ------------------------- home / discovery ------------------------- */

  /** YouTube Music home feed in its native shape (ordered titled sections). */
  getHome: async (filter: string | null = null) => ytMusicService.getHome(filter),

  /** Native home plus the legacy row aliases older screens still read. */
  getHomePreviews: async (_languages: string[] = getMusicLanguages()) =>
    ytMusicService.getHomePreviews(),

  /* ---------------------- native YouTube responses -------------------- */

  search: async (
    query: string,
    type: "song" | "album" | "artist" | "playlist" = "song",
    limit = 20,
  ) => ytMusicService.search(query, type, limit),

  getAlbum: async (id: string) => ytMusicService.getAlbum(id),

  getPlaylist: async (id: string) => ytMusicService.getPlaylist(id),

  getArtist: async (id: string) => ytMusicService.getArtist(id),

  getUpNext: async (id: string, limit = 25) =>
    ytMusicService.getUpNext(id, limit),

  getSpecialForYou: async (_languages: string[] = getMusicLanguages()) => {
    // YouTube has no direct equivalent; reuse the home shelves so the row is
    // populated rather than empty.
    const home = await ytMusicService.getHomePreviews();
    return {
      ...home,
      // Native songs from the YouTube shelves, kept in the YouTube object shape.
      list:
        home.sections
          ?.flatMap((section) => section.items)
          .filter((item) => item.type === "song") ?? [],
    };
  },

  /* ------------------------------ search ------------------------------ */

  getGlobalSearch: async (query: string) =>
    ytMusicService.getGlobalSearch(query),

  getDetailedSearchResults: async (query: string, _n = 20, _p = 1) =>
    ytMusicService.getDetailedSearchResults(query),

  searchSongs: async (query: string, page = 0, limit = 10) =>
    ytMusicService.searchSongs(query, page, limit),

  searchAlbums: async (query: string, page = 0, limit = 10) =>
    ytMusicService.searchAlbums(query, page, limit),

  searchArtists: async (query: string, page = 0, limit = 10) =>
    ytMusicService.searchArtists(query, page, limit),

  searchPlaylists: async (query: string, page = 0, limit = 10) =>
    ytMusicService.searchPlaylists(query, page, limit),

  getSearchSuggestions: async (query: string) =>
    ytMusicService.getSearchSuggestions(query),

  /* ----------------------------- details ------------------------------ */

  getSongByIdandLink: async (ids: string, link?: string) =>
    ytMusicService.getSongByIdandLink(ids, link),

  getAlbumById: async (id: string) => ytMusicService.getAlbumById(id),

  getAlbumDetails: async (
    albumId: string | null,
    albumUrl: string | null,
    page = 0,
    limit = 0,
  ) => ytMusicService.getAlbumDetails(albumId, albumUrl, page, limit),

  getPlaylistById: async (id: string) => ytMusicService.getPlaylistById(id),

  getPlaylistDetails: async (
    playlistId: string | null,
    playlistUrl: string,
    page = 0,
    limit = 10,
  ) =>
    ytMusicService.getPlaylistDetails(playlistId, playlistUrl, page, limit),

  getArtistDetails: async (
    id: string | null,
    link: string | null = null,
    _type = "artist",
    page = 0,
    _songCount = 10,
    _albumCount = 10,
    _sortBy = "",
    _sortOrder = "desc",
  ) => ytMusicService.getArtistDetails(id, link, "artist", page),

  getSuggestedSongs: async (id: string, limit = 5) =>
    ytMusicService.getSuggestedSongs(id, limit),

  /* ------------------------------ lyrics ------------------------------ */

  /**
   * Legacy signature (track name + artists). YouTube needs the video id, so the
   * new `useSyncedLyrics` hook calls `ytMusicService.getLyrics` directly; this
   * stays for any untouched screen.
   */
  getLyrics: async (trackName: string, _artistCandidates: any[]) => {
    if (!isYtVideoId(trackName)) return "";
    const lines = await ytMusicService.getLyrics(trackName);
    if (!lines.length) return "";
    return lines.map((line) => `[${msToLrc(line.timeMs)}] ${line.text}`).join("\n");
  },
};

function msToLrc(ms: number): string {
  const total = Math.max(0, Math.round(ms / 10));
  const centis = total % 100;
  const seconds = Math.floor(total / 100) % 60;
  const minutes = Math.floor(total / 6000);
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

export default musicService;
