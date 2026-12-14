import AddLibraryIcon from "@/assets/app-icons/add-library.svg";
import ChevronLeftIcon from "@/assets/app-icons/chevron-left.svg";
import DownloadIcon from "@/assets/app-icons/download.svg";
import DownloadOffline from "@/assets/app-icons/downloadOffline.svg";
import MoreIcon from "@/assets/app-icons/more.svg";
import PlayIcon from "@/assets/app-icons/play.svg";
import SaveToLibraryIcon from "@/assets/app-icons/savetolibrary.svg";
import SearchIcon from "@/assets/app-icons/search.svg";
import { musicService } from "@/src/services/musicService";
import { useDownloadStore } from "@/src/store/useDownloadStore";
import { usePlayerStore } from "@/src/store/usePlayerStore";
import { usePlaylistStore } from "@/src/store/usePlaylistStore";
import {
  extractAccentColor,
  ExtractedColors,
} from "@/src/utils/extractAccentColor";
import { formatDuration, formatPlayCount } from "@/src/utils/transform";
import { AlbumResponse, Song } from "@/types/jiosaavn";
import { useNetInfo } from "@react-native-community/netinfo";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import PlayingIndicator from "./PlayingIndicator";
interface AlbumDetailProps {
  route: {
    params: {
      album?: AlbumResponse;
    };
  };
  navigation: any;
  onLoadMore?: () => void;
  isMoreLoading?: boolean;
  isLoading?: boolean;
}

const TypedFlashList = FlashList as any;

/** Join album artist names the way YouTube Music does: `A & B`, `A, B & C`. */
const joinArtistNames = (names: string[]): string => {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
};

const TrackItem = React.memo(function TrackItem({
  item,
  index,
  artistName,
  isCurrent,
  onPress,
  albumId,
}: {
  item: Song;
  index: number;
  artistName: string;
  isCurrent: boolean;
  onPress: () => void;
  albumId?: string;
}) {
  const imageUri = item.image?.[1]?.url || item.image?.[0]?.url || "";
  // Album/EP/single rows have no per-track artwork, but they do name every
  // performer. Show those names (falling back to the album artist) instead of
  // an empty byline.
  const trackArtists = (item.artists?.primary ?? [])
    .map((entry) => entry?.name)
    .filter(Boolean)
    .join(", ");
  const artist =
    trackArtists ||
    artistName ||
    (item as any).primaryArtists ||
    "Unknown Artist";
  const duration = item.duration ? formatDuration(item.duration) : "";
  const meta = [
    artist,
    duration,
    item.playCount ? formatPlayCount(item.playCount) : "",
  ]
    .filter(Boolean)
    .join(" • ");
  const expandMoreOption = usePlayerStore((s) => s.expandMoreOption);
  const setSelectedSongOption = usePlayerStore((s) => s.setSelectedSongOption);
  const setShowDeleteDownloadOption = usePlayerStore(
    (s) => s.setShowDeleteDownloadOption,
  );

  const isDownloaded = useDownloadStore((s) => s.downloadedTracks.has(item.id));
  const progress = useDownloadStore((s) => s.downloadProgress.get(item.id));
  const netInfo = useNetInfo();
  const isOffline = netInfo.isConnected === false;
  const isOfflineTrack = isOffline && isDownloaded;

  const handleOption = async (songItem: any) => {
    const response = await musicService.getSongByIdandLink(
      songItem.id,
      songItem.url,
    );
    if (response.success && response.data[0]) {
      setSelectedSongOption(response.data[0]);
    } else {
      setSelectedSongOption(songItem);
    }
    setShowDeleteDownloadOption(albumId === "downloaded-songs");
    expandMoreOption();
  };
  return (
    <TouchableOpacity
      activeOpacity={isOffline && !isDownloaded ? 1 : 0.7}
      style={[
        styles.trackItem,
        isCurrent && styles.activeTrackItem,
        isOffline && !isDownloaded && { opacity: 0.5 },
      ]}
      onPress={onPress}
      disabled={isOffline && !isDownloaded}
    >
      {/* Cover — album tracks have no artwork, so show their track number */}
      <View style={styles.imageContainer}>
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={styles.trackImage} />
        ) : (
          <View style={styles.trackIndexPlaceholder}>
            <Text style={styles.trackIndexText}>{index + 1}</Text>
          </View>
        )}

        {isCurrent && (
          <View style={styles.playingOverlay}>
            <PlayingIndicator />
          </View>
        )}
      </View>

      <View style={styles.trackInfo}>
        <Text
          style={[styles.trackTitle, isCurrent && styles.activeTrackTitle]}
          numberOfLines={1}
        >
          {item.name}
        </Text>

        <View style={styles.trackSubRow}>
          {!!item.explicitContent && (
            <View style={styles.explicitBadge}>
              <Text style={styles.explicitText}>E</Text>
            </View>
          )}

          <Text
            style={styles.trackSub}
            className="font-sans-regular"
            numberOfLines={1}
          >
            {meta}
          </Text>
        </View>
      </View>

      {/* Download Status overlay in list */}
      {isDownloaded && (
        <View style={{ marginRight: 8, justifyContent: "center" }}>
          <DownloadOffline
            width={23}
            height={23}
            // color="#ffffffff"
            fill="#ffffffff"
          />
        </View>
      )}

      {progress?.state === "downloading" && (
        <View style={{ marginRight: 8, justifyContent: "center" }}>
          <Text style={{ color: "white", fontSize: 12, fontWeight: "bold" }}>
            {Math.round(progress.progress * 100)}%
          </Text>
        </View>
      )}

      <TouchableOpacity
        onPress={() => handleOption(item)}
        style={styles.trackMore}
      >
        <MoreIcon fill="#9ca3af" width={20} height={20} />
      </TouchableOpacity>
    </TouchableOpacity>
  );
});

const AlbumDetailScreen = ({
  route,
  navigation,
  onLoadMore,
  isMoreLoading,
  isLoading,
}: AlbumDetailProps) => {
  const { album } = route.params;
  const songs = album?.songs || [];
  // Album headers list every credited artist. Prefer that group, then the
  // native string shape (`artists: "A & B"`), then a single `artistName`.
  const albumArtistGroup = React.useMemo<any>(() => {
    const raw = (album as any)?.artists;
    if (!raw) return null;
    if (typeof raw === "string") {
      const name = raw.trim();
      if (!name) return null;
      const artist = {
        id: "",
        name,
        role: "artist",
        type: "artist",
        image: [],
        url: "",
      };
      return { primary: [artist], featured: [], all: [artist] };
    }
    if (Array.isArray(raw)) {
      const primary = raw
        .map((entry: any) =>
          typeof entry === "string" ? { name: entry } : entry,
        )
        .filter((entry: any) => entry?.name);
      if (!primary.length) return null;
      return { primary, featured: [], all: primary };
    }
    if (raw.primary?.length || raw.all?.length) {
      const primary = raw.primary?.length ? raw.primary : raw.all;
      return {
        primary,
        featured: raw.featured ?? [],
        all: raw.all?.length ? raw.all : primary,
      };
    }
    return null;
  }, [album]);

  const albumArtistList = [
    ...(albumArtistGroup?.primary ?? []),
    ...(albumArtistGroup?.all ?? []),
  ]
    .map((entry: any) => (typeof entry === "string" ? entry : entry?.name))
    .filter(Boolean);
  const albumArtistNames =
    albumArtistList.length > 0
      ? joinArtistNames(Array.from(new Set<string>(albumArtistList)))
      : album?.artistName || "";
  const artistName = albumArtistNames;

  // Album tracks carry no artwork of their own and can also omit their artist
  // credits. Give the player the album's square cover and artist fallback so
  // the full player does not show a video still or "Unknown Artist".
  const playableSongs = React.useMemo(() => {
    const artwork = album?.image ?? [];
    return songs.map((song) => {
      const primary = (song as any).primaryArtists as string | undefined;
      const trackArtists = (song.artists?.primary ?? [])
        .map((entry) => entry?.name)
        .filter((name): name is string => !!name);
      const hasTrackArtists =
        trackArtists.length > 0 ||
        (!!primary && !/^unknown artist$/i.test(primary.trim()));

      if (hasTrackArtists && song.image?.length) return song;

      return {
        ...song,
        image: song.image?.length ? song.image : artwork,
        ...(hasTrackArtists
          ? {}
          : {
              primaryArtists:
                albumArtistNames || primary || "Unknown Artist",
              artists: albumArtistGroup ?? song.artists,
            }),
      };
    });
  }, [songs, album, albumArtistNames, albumArtistGroup]);

  const artistImage =
    album?.artists?.primary?.[0]?.image[0]?.url || album?.image?.[0]?.url || "";
  const highResCover = album?.image?.[album?.image?.length - 1]?.url || "";
  const setQueue = usePlayerStore((state) => state.setQueue);
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const savedAlbums = usePlaylistStore((s) => s.savedAlbums);
  const addAlbumToLibrary = usePlaylistStore((s) => s.addAlbumToLibrary);
  const removeAlbumFromLibrary = usePlaylistStore(
    (s) => s.removeAlbumFromLibrary,
  );

  const loadSavedAlbums = usePlaylistStore((s) => s.loadSavedAlbums);
  const { width, height } = useWindowDimensions();
  const isShortScreen = height < 700;
  const coverSize = isShortScreen
    ? Math.min(width * 0.45, 160)
    : Math.min(width * 0.55, 220);
  const backdropHeight = isShortScreen ? 280 : Math.min(height * 0.45, 380);
  const [albumBgColor, setAlbumBgColor] = useState<ExtractedColors | string>(
    "#000",
  );

  const downloadedTracks = useDownloadStore((s) => s.downloadedTracks);
  const downloadProgress = useDownloadStore((s) => s.downloadProgress);
  const downloadPlaylistAction = useDownloadStore((s) => s.downloadPlaylist);

  const downloadStats = React.useMemo(() => {
    if (!songs || songs.length === 0) {
      return { isAllDownloaded: false, isDownloading: false, progress: 0 };
    }

    let downloadedCount = 0;
    let downloadingCount = 0;
    let totalProgress = 0;

    songs.forEach((song) => {
      if (downloadedTracks.has(song.id)) {
        downloadedCount++;
        totalProgress += 1;
      } else {
        const prog = downloadProgress.get(song.id);
        if (prog) {
          if (prog.state === "downloading" || prog.state === "pending") {
            downloadingCount++;
            totalProgress += prog.progress;
          }
        }
      }
    });

    const isAllDownloaded = downloadedCount === songs.length;
    const isDownloading = downloadingCount > 0;
    const avgProgress = songs.length > 0 ? totalProgress / songs.length : 0;

    return {
      isAllDownloaded,
      isDownloading,
      progress: avgProgress,
    };
  }, [songs, downloadedTracks, downloadProgress]);

  const handleDownloadPlaylist = () => {
    if (!album || !songs || songs.length === 0) return;
    Alert.alert(
      "Download Playlist",
      `Are you sure you want to download the whole playlist "${album.name || album.title}"?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Download",
          onPress: () => {
            downloadPlaylistAction(album.id, playableSongs);
          },
        },
      ],
    );
  };

  useEffect(() => {
    loadSavedAlbums();
  }, []);

  const isSaved = savedAlbums.some((a) => a.id === album?.id);

  useEffect(() => {
    let isMounted = true;
    async function updateColor() {
      const colorData = await extractAccentColor({
        trackImage: highResCover,
        checkMounted: () => isMounted,
      });
      if (isMounted) {
        setAlbumBgColor(colorData);
      }
    }
    updateColor();
    return () => {
      isMounted = false;
    };
  }, [highResCover]);

  const totalDurationSeconds = React.useMemo(
    () => songs.reduce((acc, song) => acc + (song.duration || 0), 0),
    [songs],
  );

  const formatTotalTime = (seconds: number) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    if (hrs > 0) return `${hrs} hr ${mins} min`;
    return `${mins} min`;
  };

  const albumTrackCount = album?.songCount || songs.length;
  const albumYearText =
    album?.year !== null &&
    album?.year !== undefined &&
    album.year !== "Unknown"
      ? String(album.year)
      : null;
  // Native headers expose `year: "2026"`; the proxy shape folds the type into
  // the year (`"Album • 2026"`), so avoid printing the type twice.
  const yearHasType = !!albumYearText && albumYearText.includes("•");
  const albumMeta = [
    !yearHasType && album?.type
      ? album.type.charAt(0).toUpperCase() + album.type.slice(1)
      : null,
    albumYearText,
    albumTrackCount
      ? `${albumTrackCount} ${albumTrackCount === 1 ? "song" : "songs"}`
      : null,
    totalDurationSeconds > 0
      ? formatTotalTime(totalDurationSeconds)
      : null,
  ]
    .filter(Boolean)
    .join(" • ");

  const handleSaveAlbum = () => {
    if (!album) return;
    if (isSaved) {
      removeAlbumFromLibrary(album.id);
    } else {
      addAlbumToLibrary(album);
    }
  };

  const renderHeader = React.useMemo(
    () => (
      <View style={styles.listHeader}>
        <Image
          source={{
            uri: highResCover ? highResCover : songs?.[0]?.image?.[2]?.url,
          }}
          style={[styles.mainCover, { width: coverSize, height: coverSize }]}
          contentFit="cover"
          transition={500}
        />

        <Text style={styles.mainTitle} className="tracking-tighter">
          {album?.name || album?.title}
        </Text>

        {!!albumArtistNames && (
          <Text style={styles.mainArtists} numberOfLines={2}>
            {albumArtistNames}
          </Text>
        )}

        {!!albumMeta && (
          <Text style={styles.mainMeta} numberOfLines={2}>
            {albumMeta}
          </Text>
        )}

        <View style={styles.descriptionContainer}>
          <Text
            style={styles.descriptionText}
            className=" text-center tracking-tight"
            numberOfLines={2}
          >
            {album?.description
              ? album.description.replace(/\s*\n\s*/g, "\n").trim()
              : ""}
          </Text>
        </View>
        {album?.id !== "downloaded-songs" && (
          <View style={styles.actionRow}>
            <TouchableOpacity
              style={styles.actionCircleBtn}
              onPress={handleDownloadPlaylist}
              disabled={
                downloadStats.isAllDownloaded || downloadStats.isDownloading
              }
            >
              {downloadStats.isAllDownloaded ? (
                <DownloadOffline fill="white" width={24} height={24} />
              ) : downloadStats.isDownloading ? (
                <Text
                  style={{ color: "white", fontSize: 11, fontWeight: "bold" }}
                >
                  {Math.round(downloadStats.progress * 100)}%
                </Text>
              ) : (
                <DownloadIcon fill="white" width={24} height={24} />
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.mainPlayBtn}
              onPress={() => setQueue(playableSongs)}
            >
              <PlayIcon fill="white" width={50} height={50} />
            </TouchableOpacity>
            {!(
              album?.id === "liked-songs" || album?.id.startsWith("playlist-")
            ) ? (
              <TouchableOpacity
                style={styles.actionCircleBtn}
                onPress={handleSaveAlbum}
              >
                {isSaved ? (
                  <SaveToLibraryIcon fill="white" width={24} height={24} />
                ) : (
                  <AddLibraryIcon fill="white" width={24} height={24} />
                )}
              </TouchableOpacity>
            ) : (
              <View style={{ width: 44 }} />
            )}
          </View>
        )}
      </View>
    ),
    [
      highResCover,
      album,
      albumArtistNames,
      albumMeta,
      setQueue,
      songs,
      playableSongs,
      isSaved,
      downloadStats,
      handleDownloadPlaylist,
    ],
  );

  const renderFooter = React.useMemo(
    () => (
      <>
        <View style={styles.footerContainer}>
          <Text style={styles.footerText}>
            {songs.length} songs • {formatTotalTime(totalDurationSeconds)}
          </Text>
          {!!album?.playCount && (
            <Text style={styles.footerSubText}>
              {formatPlayCount(album.playCount)} plays
            </Text>
          )}
        </View>

        {isMoreLoading && (
          <ActivityIndicator style={{ marginVertical: 20 }} color="white" />
        )}
      </>
    ),
    [songs.length, totalDurationSeconds, album?.playCount, isMoreLoading],
  );

  return (
    <View style={styles.container}>
      <View
        style={{
          height: backdropHeight,
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
        }}
      >
        {/* <Image
          source={{ uri: highResCover }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          blurRadius={30}
        /> */}
        <LinearGradient
          colors={[
            typeof albumBgColor === "string"
              ? albumBgColor
              : albumBgColor?.dominant || albumBgColor?.average || "#000",
            // "rgba(5,5,5,0.9)",
            "rgba(5,5,5,0.8)",
            "#050505",
          ]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <SafeAreaView style={{ flex: 1 }}>
        <View style={styles.headerNav}>
          <TouchableOpacity onPress={() => navigation.goBack()} className="p-2">
            <ChevronLeftIcon fill="white" width={28} height={28} />
          </TouchableOpacity>

          <View style={styles.headerTitleContainer}>
            <View style={styles.headerArtistRow}>
              <Image
                source={{
                  uri: artistImage,
                }}
                style={styles.headerAvatar}
              />
              <Text style={styles.headerArtist} numberOfLines={1}>
                {artistName}
              </Text>
            </View>
            <Text style={styles.headerSubtitle}>
              {album?.type} • {album?.year}
            </Text>
          </View>

          <TouchableOpacity className="p-2">
            <SearchIcon
              onPress={() => navigation.navigate("search")}
              fill="white"
              width={24}
              height={24}
            />
          </TouchableOpacity>
        </View>

        {!album || isLoading ? (
          <View
            style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
          >
            <ActivityIndicator size="large" color="white" />
          </View>
        ) : (
          <TypedFlashList
            data={songs}
            renderItem={({ item, index }: any) => {
              const isCurrent = currentTrack?.id === item.id;
              return (
                <TrackItem
                  item={item}
                  index={index}
                  artistName={artistName}
                  isCurrent={isCurrent}
                  onPress={() => setQueue(playableSongs, index)}
                  albumId={album?.id}
                />
              );
            }}
            estimatedItemSize={76}
            drawDistance={300}
            onEndReached={onLoadMore}
            onEndReachedThreshold={0.1}
            removeClippedSubviews={true}
            showsVerticalScrollIndicator={false}
            keyExtractor={(item: Song) => item.id}
            ListHeaderComponent={renderHeader}
            ListFooterComponent={renderFooter}
            contentContainerStyle={{ paddingBottom: 150 }}
          />
        )}
      </SafeAreaView>
    </View>
  );
};

export default AlbumDetailScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#050505",
  },
  headerNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
    zIndex: 10,
  },
  headerTitleContainer: {
    alignItems: "center",
    flex: 1,
  },
  headerArtistRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 2,
  },
  headerAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    marginRight: 6,
  },
  headerArtist: {
    color: "white",
    fontSize: 14,
    // fontWeight: "bold",
    fontFamily: "sans-semibold",
  },
  headerSubtitle: {
    color: "#e8e9ebff",
    fontSize: 9,
    textTransform: "uppercase",
    letterSpacing: 1,
    fontFamily: "sans-medium",
  },
  listHeader: {
    paddingHorizontal: 24,
    alignItems: "center",
    paddingVertical: 20,
  },
  mainCover: {
    borderRadius: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 15,
  },
  miniArt: {
    borderRadius: 4,
  },
  mainTitle: {
    color: "white",
    fontSize: 26,
    // fontWeight: "bold",
    fontFamily: "sans-bold",
    marginTop: 24,

    textAlign: "center",
  },
  mainArtists: {
    color: "#e5e7eb",
    fontSize: 15,
    fontFamily: "sans-medium",
    marginTop: 8,
    paddingHorizontal: 10,
    textAlign: "center",
  },
  mainMeta: {
    color: "#9ca3af",
    fontSize: 13,
    fontFamily: "sans-regular",
    marginTop: 4,
    paddingHorizontal: 10,
    textAlign: "center",
  },
  descriptionContainer: {
    marginTop: 5,
    paddingHorizontal: 10,
  },
  descriptionText: {
    color: "#9ca3af",
    fontSize: 14,
    fontFamily: "sans-regular",
    lineHeight: 20,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    marginTop: 10,
    paddingHorizontal: 50,
  },
  actionCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.1)",
    justifyContent: "center",
    alignItems: "center",
  },
  mainPlayBtn: {
    width: 64,
    height: 64,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  trackItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    // borderRadius: 12,
  },
  activeTrackItem: {
    backgroundColor: "rgb(255, 255, 255,0.1)",
  },
  trackImage: {
    width: 48,
    height: 48,
    borderRadius: 8,
  },
  trackInfo: {
    flex: 1,
    marginLeft: 16,
  },
  trackTitle: {
    color: "white",
    fontSize: 16,
    // fontWeight: "500",
    fontFamily: "sans-medium",
  },
  activeTrackTitle: {
    color: "#ffffffff",
  },
  imageContainer: {
    width: 56,
    height: 56,
    borderRadius: 8,
    zIndex: 999,
    overflow: "hidden",
    position: "relative",
  },
  trackIndexPlaceholder: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#181818",
  },
  trackIndexText: {
    color: "#9ca3af",
    fontSize: 15,
    fontFamily: "sans-regular",
  },

  // trackImage: {
  //   width: "100%",
  //   height: "100%",
  // },

  playingOverlay: {
    height: "100%",
    width: "86%",
    position: "absolute",
    top: 0,
    overflow: "hidden",
    left: 0,
    // backgroundColor: "rgba(230, 225, 225, 0.45)",
    justifyContent: "center",
    alignItems: "center",
  },
  trackSubRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 4,
  },
  explicitBadge: {
    backgroundColor: "#4b5563",
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 2,
    marginRight: 6,
  },
  explicitText: {
    color: "#050505",
    fontSize: 8,
    fontWeight: "bold",
  },
  trackSub: {
    color: "#9ca3af",
    fontSize: 13,
  },
  trackMore: {
    padding: 8,
  },
  footerContainer: {
    padding: 24,
    alignItems: "center",
  },
  footerText: {
    color: "#9ca3af",
    fontSize: 14,
    // fontWeight: "500",
    fontFamily: "sans-medium",
  },
  footerSubText: {
    color: "#6b7280",
    fontSize: 12,
    marginTop: 4,
    fontFamily: "sans-regular",
  },
});
