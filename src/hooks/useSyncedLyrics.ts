import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { fetchLyrics, queryFromTrack } from "../services/lyrics/repository";

/**
 * Word-synced lyrics for the current track.
 *
 * `track` is the Nitro track (its `extraPayload.song` carries the Beats
 * `SongDetail`). The query is only built when the lyrics panel is open, so
 * browsing never pays for it.
 */
export function useSyncedLyrics(track: any, enabled = false) {
  const query = useMemo(() => queryFromTrack(track ?? {}), [track]);

  return useQuery({
    queryKey: [
      "synced-lyrics",
      query.title,
      query.artist,
      query.durationSeconds,
      query.videoId,
      query.isrc,
    ],
    queryFn: () => fetchLyrics(query),
    enabled: enabled && (!!query.title || !!query.isrc),
    staleTime: 1000 * 60 * 60 * 12,
    gcTime: 1000 * 60 * 60 * 24,
  });
}
