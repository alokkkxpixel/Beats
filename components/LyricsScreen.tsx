import PauseIcon from "@/assets/app-icons/pause.svg";
import PlayIcon from "@/assets/app-icons/play.svg";
import Statminus from "@/assets/app-icons/stat-minus.svg";
import { SyncedLyrics } from "@/components/SyncedLyrics";
import { useSyncedLyrics } from "@/src/hooks/useSyncedLyrics";
import { usePlayerStore } from "@/src/store/usePlayerStore";
import { useCallback, useMemo } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import {
  TrackPlayer,
  useNowPlaying,
  useOnPlaybackProgressChange,
} from "react-native-nitro-player";
import { useShallow } from "zustand/shallow";
import ProgressSection from "./ProgressSection";

export default function LyricsScreen() {
  const nowPlaying = useNowPlaying();
  const progress = useOnPlaybackProgressChange();
  const { height: windowHeight } = useWindowDimensions();

  const { currentTrack, minimizeLyrics, isPlaying, isLoading, isLyricsOpen } =
    usePlayerStore(
      useShallow((s) => ({
        currentTrack: s.currentTrack,
        minimizeLyrics: s.minimizeLyrics,
        isPlaying: s.isPlaying,
        isLoading: s.isLoading,
        isLyricsOpen: s.isLyricsOpen,
      })),
    );

  const playerData = nowPlaying;
  const track = playerData?.currentTrack || currentTrack;
  const originalSong = (track as any)?.extraPayload?.song || track;

  const trackTitle =
    (track as any)?.title ||
    (originalSong as any)?.title ||
    (originalSong as any)?.name ||
    "";

  const artistName =
    (track as any)?.artist ||
    (originalSong as any)?.artist ||
    (originalSong as any)?.primaryArtists ||
    (originalSong as any)?.subtitle ||
    "Unknown Artist";

  // Word-synced Apple TTML first, then line-synced fallbacks. This replaces the
  // old `useLyrics` + `react-native-lyric` renderer.
  const { data: lyrics, isLoading: loadingLyrics } = useSyncedLyrics(
    track,
    isLyricsOpen,
  );
  const lines = lyrics?.lines ?? [];
  const lyricsNotFound = !loadingLyrics && lines.length === 0;

  // Header (~120px) + Bottom controls (~160px) = ~280px of non-lyrics space
  const lyricsHeight = Math.max(windowHeight - 280, 200);

  // Progress is reported in seconds by Nitro.
  const currentPositionMs = useMemo(() => {
    return (
      ((progress as any)?.position ?? (progress as any)?.currentTime ?? 0) * 1000
    );
  }, [progress]);

  const handleSeek = useCallback(async (millisecond: number) => {
    if (millisecond >= 0) await TrackPlayer.seek(millisecond / 1000);
  }, []);

  const togglePlay = useCallback(async () => {
    if (isPlaying) await TrackPlayer.pause();
    else await TrackPlayer.play();
  }, [isPlaying]);

  return (
    <View className="flex-1 justify-between">
      {/* Header */}
      <View className="flex-row items-center px-6 pt-5 pb-4">
        <TouchableOpacity onPress={() => minimizeLyrics()} className="p-1">
          <Statminus height={24} width={24} />
        </TouchableOpacity>
        <View className="flex-1 ml-4 justify-center">
          <Text className="text-white text-xl font-sans-bold" numberOfLines={1}>
            {trackTitle || "Unknown Track"}
          </Text>
          <Text
            className="text-neutral-400 text-sm font-sans-regular mt-0.5"
            numberOfLines={1}
          >
            {artistName}
          </Text>
        </View>
        {lyrics?.wordSynced ? (
          <View className="px-2 py-1 rounded-full bg-white/10">
            <Text className="text-white text-[10px] font-sans-medium">
              Word sync
            </Text>
          </View>
        ) : null}
      </View>

      {/* Lyrics */}
      <View className="flex-1 px-6">
        {loadingLyrics ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="large" color="#ffffff" />
            <Text className="text-neutral-400 font-sans-medium mt-4">
              Loading lyrics...
            </Text>
          </View>
        ) : lyricsNotFound ? (
          <View className="flex-1 items-center justify-center">
            <Text className="text-neutral-400 font-sans-medium text-lg">
              Lyrics not found
            </Text>
          </View>
        ) : (
          <SyncedLyrics
            lines={lines}
            positionMs={currentPositionMs}
            height={lyricsHeight}
            onSeek={handleSeek}
          />
        )}
      </View>

      {/* Bottom Controls Area */}
      <View className="h-40 px-6 pt-2 mb-5 border-t border-white/10">
        <ProgressSection />

        <Pressable
          style={styles.playButton}
          onPress={togglePlay}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator
              size="large"
              color="white"
              style={{ width: 70, height: 70 }}
            />
          ) : isPlaying ? (
            <PauseIcon width={70} height={70} fill="white" />
          ) : (
            <PlayIcon width={70} height={70} fill="white" />
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  playButton: {
    justifyContent: "center",
    alignItems: "center",
  },
});
