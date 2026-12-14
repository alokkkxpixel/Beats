import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { getMusicLanguages } from "../lib/storage";
import { musicService } from "../services/musicService";

/**
 * All hooks go straight to YouTube Music. Query keys no longer carry a source
 * and the QueryClient does not persist anything, so every mount/refresh fetches
 * fresh data and can never mix catalogues.
 */

export const useLyrics = (
  trackName: string,
  artistCandidates: string[],
  isLyricsOpen: boolean = false,
) => {
  return useQuery({
    queryKey: ["lyrics", trackName, artistCandidates],
    queryFn: () => musicService.getLyrics(trackName, artistCandidates),
    enabled: !!trackName && !!artistCandidates && isLyricsOpen,
  });
};

export const useHomePreviews = (languages: string[] = getMusicLanguages()) => {
  return useQuery({
    // The version segment forces a new cache entry after the parser started
    // returning shelf subtitles. Without it, a hot-reloaded app keeps the old
    // in-memory home response (titles only) and the subtitles never appear.
    queryKey: ["home-previews", "native-v2", languages.join(",")],
    queryFn: () => musicService.getHomePreviews(languages),
  });
};

export const useSpecialForYou = (languages: string[] = getMusicLanguages()) => {
  return useQuery({
    queryKey: ["special-for-you", languages.join(",")],
    queryFn: () => musicService.getSpecialForYou(languages),
  });
};

export const usePlaylist = (
  playlistId: string | null,
  playlistUrl: string | null = null,
) => {
  return useQuery({
    queryKey: ["playlist", playlistId || playlistUrl],
    queryFn: async () => {
      const result =
        playlistUrl && (!playlistId || playlistId === "null")
          ? await musicService.getPlaylistDetails(playlistId, playlistUrl)
          : await musicService.getPlaylistById(playlistId!);
      return result as any;
    },
    enabled: !!playlistId || !!playlistUrl,
  });
};

export const usePlaylistInfinite = (
  playlistId: string | null,
  playlistUrl: string | null,
) => {
  return useInfiniteQuery({
    queryKey: ["playlist-infinite", playlistId || playlistUrl],

    queryFn: ({ pageParam = 0 }) =>
      musicService.getPlaylistDetails(
        playlistId,
        playlistUrl!,
        pageParam,
        10,
      ),

    initialPageParam: 0,

    getNextPageParam: (lastPage: any, allPages) => {
      const songs = lastPage?.songs ?? lastPage?.list ?? [];
      // If the API returned fewer songs than the limit, we've reached the end
      if (!songs || songs.length < 10) return undefined;
      // Next page index = number of pages fetched so far
      return allPages.length;
    },

    enabled: !!playlistId || !!playlistUrl,
  });
};

export const useAlbumInfinite = (
  albumId: string | null,
  albumUrl: string | null,
) => {
  return useInfiniteQuery({
    queryKey: ["album-infinite", albumId || albumUrl],

    queryFn: ({ pageParam = 0 }) =>
      musicService.getAlbumDetails(albumId, albumUrl!, pageParam, 10),

    initialPageParam: 0,

    getNextPageParam: (lastPage: any, allPages) => {
      const songs = lastPage?.songs ?? [];

      if (!songs.length) return undefined;

      // 🔥 stop if same as previous page
      if (allPages.length > 1) {
        const prev = allPages[allPages.length - 2];

        const prevIds = prev?.songs?.map((s: any) => s.id).join(",");
        const currIds = songs.map((s: any) => s.id).join(",");

        if (prevIds === currIds) {
          return undefined; // 🚫 STOP pagination
        }
      }

      return allPages.length;
    },

    enabled: !!albumId || !!albumUrl,
  });
};

export const useAlbum = (
  albumId: string | null,
  albumUrl: string | null = null,
) => {
  return useQuery({
    queryKey: ["album", albumId || albumUrl],
    queryFn: async () => {
      const result =
        albumUrl && (!albumId || albumId === "null")
          ? await musicService.getAlbumDetails(albumId, albumUrl!)
          : await musicService.getAlbumById(albumId!);
      return result as any;
    },
    enabled: !!albumId || !!albumUrl,
  });
};

export const useGlobalSearch = (query: string) => {
  return useQuery({
    queryKey: ["global-search", query],
    queryFn: () => musicService.getGlobalSearch(query),
    enabled: !!query,
  });
};

export const useSearchSongs = (query: string, page = 0, limit = 10) => {
  return useQuery({
    queryKey: ["search-songs", query, page, limit],
    queryFn: () => musicService.searchSongs(query, page, limit),
    enabled: !!query,
  });
};

export const useDetailedSearch = (query: string, n = 20, p = 1) => {
  return useQuery({
    queryKey: ["detailed-search", query, n, p],
    queryFn: () => musicService.getDetailedSearchResults(query, n, p),
    enabled: !!query,
  });
};

export const useSearchSuggestions = (query: string) => {
  return useQuery({
    queryKey: ["search-suggestions", query],
    queryFn: () => musicService.getSearchSuggestions(query),
    enabled: !!query,
  });
};

export const useSearchInfinite = (
  query: string,
  type: "songs" | "albums" | "artists" | "playlists",
) => {
  return useInfiniteQuery({
    queryKey: ["search-infinite", query, type],
    queryFn: ({ pageParam = 0 }) => {
      switch (type) {
        case "songs":
          return musicService.searchSongs(query, pageParam, 20);
        case "albums":
          return musicService.searchAlbums(query, pageParam, 20);
        case "artists":
          return musicService.searchArtists(query, pageParam, 20);
        case "playlists":
          return musicService.searchPlaylists(query, pageParam, 20);
        default:
          return musicService.searchSongs(query, pageParam, 20);
      }
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage: any) => {
      const results = lastPage?.data?.results || [];
      if (results.length < 20) return undefined;
      return (lastPage?.data?.start || 0) + 20;
    },
    enabled: !!query && !!type,
  });
};

export const useArtist = (
  artistId: string | null,
  artistUrl: string | null = null,
  options?: {
    page?: number;
    songCount?: number;
    albumCount?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  },
) => {
  const artistKey = artistId || artistUrl;
  const page = options?.page ?? 0;
  const songCount = options?.songCount ?? 10;
  const albumCount = options?.albumCount ?? 10;
  const sortBy = options?.sortBy ?? "";
  const sortOrder = options?.sortOrder ?? "desc";

  return useQuery({
    queryKey: [
      "artist",
      artistKey,
      page,
      songCount,
      albumCount,
      sortBy,
      sortOrder,
    ],
    queryFn: () =>
      musicService.getArtistDetails(
        artistId,
        artistUrl,
        "artist",
        page,
        songCount,
        albumCount,
        sortBy,
        sortOrder,
      ),
    placeholderData: (previousData, previousQuery) => {
      const previousArtistKey = previousQuery?.queryKey?.[1];
      return previousArtistKey === artistKey ? previousData : undefined;
    },
    enabled: !!artistId || !!artistUrl,
  });
};

/**
 * Full YouTube Music artist page, straight from InnerTube.
 *
 * `useArtist` above still returns the legacy `ArtistType` adapter that the
 * artist catalogue page paginates. This hook returns the native response with
 * every shelf YouTube sends (Top songs, Albums, Singles & EPs, Videos, Live
 * performances, Featured on, Playlists, Fans might also like…) plus the
 * immersive header (banner, monthly audience, subscribers, about).
 */
export const useArtistNative = (
  artistId: string | null,
  artistUrl: string | null = null,
) => {
  const artistKey = artistId || artistUrl;
  return useQuery({
    // Versioned so a stale cached artist object from the old flattened mapper
    // cannot hide the new native header/shelves after a Fast Refresh.
    queryKey: ["artist-native", "v1", artistKey],
    queryFn: () => musicService.getArtist(artistId || artistUrl!),
    enabled: !!artistKey,
  });
};

export const useArtistInfinite = (
  artistId: string | null,
  artistUrl: string | null = null,
  options?: {
    tab?: "songs" | "albums";
    pageSize?: number;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
  },
) => {
  const artistKey = artistId || artistUrl;
  const tab = options?.tab ?? "songs";
  const pageSize = options?.pageSize ?? 10;
  const sortBy = options?.sortBy ?? "";
  const sortOrder = options?.sortOrder ?? "desc";

  return useInfiniteQuery({
    queryKey: [
      "artist-infinite",
      artistKey,
      tab,
      pageSize,
      sortBy,
      sortOrder,
    ],
    queryFn: ({ pageParam = 0 }) =>
      musicService.getArtistDetails(
        artistId,
        artistUrl,
        "artist",
        pageParam,
        tab === "songs" ? pageSize : 0,
        tab === "albums" ? pageSize : 0,
        sortBy,
        sortOrder,
      ),
    initialPageParam: 0,
    getNextPageParam: (lastPage: any, allPages: any[]) => {
      const currentItems =
        tab === "songs"
          ? (lastPage?.topSongs ?? [])
          : (lastPage?.topAlbums ?? []);

      if (!currentItems.length || currentItems.length < pageSize) {
        return undefined;
      }

      if (allPages.length > 1) {
        const previousPage = allPages[allPages.length - 2];
        const previousItems =
          tab === "songs"
            ? (previousPage?.topSongs ?? [])
            : (previousPage?.topAlbums ?? []);

        const previousIds = previousItems.map((item: any) => item.id).join(",");
        const currentIds = currentItems.map((item: any) => item.id).join(",");

        if (previousIds === currentIds) {
          return undefined;
        }
      }

      return allPages.length;
    },
    placeholderData: (previousData, previousQuery) => {
      const previousArtistKey = previousQuery?.queryKey?.[1];
      const previousTab = previousQuery?.queryKey?.[2];

      if (previousArtistKey === artistKey && previousTab === tab) {
        return previousData;
      }

      return undefined;
    },
    enabled: !!artistId || !!artistUrl,
  });
};
