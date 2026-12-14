/**
 * YouTube Music-native response builders.
 *
 * Every function here returns the exact shape the `ytmusic-proxy` project
 * exposes (see its `response.json`): full YouTube catalogue objects with
 * `id`, `type`, `title`, `subtitle`, `artists`, `album`, `duration`,
 * `durationSeconds`, `year`, `thumbnail` and `views`.
 *
 * Nothing in this file knows about JioSaavn. The legacy `SongDetail` mapper in
 * `transform.ts` is only used as a view adapter by screens that still render
 * the old track model.
 */
import type {
  YtAlbumResponse,
  YtArtistResponse,
  YtHome,
  YtHomeResponse,
  YtItem,
  YtPlaylistResponse,
  YtSearchResponse,
  YtSection,
  YtSectionResponse,
  YtSong,
  YtUpNextResponse,
} from "./types";

/** Parser item → the canonical YouTube Music song object. */
export function toYtSong(item: YtItem): YtSong {
  return {
    id: item.id,
    type: item.kind,
    title: item.title || null,
    subtitle: item.subtitle ?? null,
    artists: item.artists.map((artist) => ({
      name: artist.name,
      id: artist.id ?? null,
    })),
    album: item.album
      ? { name: item.album.name ?? null, id: item.album.id ?? null }
      : null,
    duration: item.duration ?? null,
    durationSeconds: item.durationSeconds ?? null,
    year: item.year ?? null,
    thumbnail: item.thumbnail ?? null,
    views: item.views ?? null,
  };
}

export function toYtSection(section: YtSection): YtSectionResponse {
  return {
    title: section.title,
    subtitle: section.subtitle ?? null,
    items: section.items.map(toYtSong),
  };
}

export function toYtHome(home: YtHome, filter: string | null = null): YtHomeResponse {
  const sections = home.sections
    .map(toYtSection)
    .filter((section) => section.items.length > 0);
  return {
    ok: true,
    filter,
    filters: home.filters,
    sectionCount: sections.length,
    sections,
  };
}

export function toYtSearch(
  query: string,
  type: string,
  items: YtItem[],
  limit = 20,
): YtSearchResponse {
  return {
    ok: true,
    query,
    type,
    results: items.slice(0, limit).map(toYtSong),
  };
}

export function toYtAlbum(
  id: string,
  collection: { header: { title: string; thumbnail: string | null; year: string | null; subtitle: string | null }; tracks: YtItem[] },
): YtAlbumResponse {
  return {
    ok: true,
    album: {
      id,
      title: collection.header.title || null,
      artists: collection.header.subtitle ?? null,
      year: collection.header.year ?? null,
      thumbnail: collection.header.thumbnail ?? null,
      tracks: collection.tracks.map(toYtSong),
    },
  };
}

export function toYtPlaylist(
  id: string,
  collection: {
    header: {
      title: string;
      subtitle: string | null;
      thumbnail: string | null;
      trackCount: number | null;
    };
    tracks: YtItem[];
  },
): YtPlaylistResponse {
  return {
    ok: true,
    playlist: {
      id,
      title: collection.header.title || null,
      author: collection.header.subtitle ?? null,
      thumbnail: collection.header.thumbnail ?? null,
      trackCount: collection.header.trackCount ?? collection.tracks.length,
      tracks: collection.tracks.map(toYtSong),
    },
  };
}

export function toYtArtist(
  id: string,
  page: {
    header: {
      title: string;
      thumbnail: string | null;
      banner: string | null;
      description: string | null;
      monthlyListeners: string | null;
      subscribers: string | null;
    };
    sections: YtSection[];
    description: string | null;
  },
): YtArtistResponse {
  return {
    ok: true,
    artist: {
      id,
      name: page.header.title || null,
      thumbnail: page.header.banner ?? page.header.thumbnail ?? null,
      description: page.description ?? page.header.description ?? null,
      monthlyListeners: page.header.monthlyListeners ?? null,
      subscribers: page.header.subscribers ?? null,
      sections: page.sections
        .map(toYtSection)
        .filter((section) => section.items.length > 0),
    },
  };
}

export function toYtUpNext(
  videoId: string,
  items: YtItem[],
  limit = 25,
): YtUpNextResponse {
  return {
    ok: true,
    videoId,
    playlistId: null,
    results: items
      .filter((item) => item.id !== videoId)
      .slice(0, limit)
      .map(toYtSong),
  };
}
