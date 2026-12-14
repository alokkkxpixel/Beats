import { usePlayerStore } from "@/src/store/usePlayerStore";
// FlatList is the right choice for small horizontal carousels (10-20 items).
// FlashList v2's cell recycling causes blank images and overlap for lists this small.
import defaultCover from "@/assets/app-icons/defualt-cover.png";
import { Image } from "expo-image";
import { useNavigation } from "expo-router";
import React from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import PlayingIndicator from "../PlayingIndicator";

interface TrendingSectionProps {
  title?: string;
  /** YouTube shelf strapline, rendered under the title when present. */
  subtitle?: string;
  /** Native YouTube items or legacy playlist/album objects. */
  data: any[];
  type: string;
  onMorePress?: () => void;
}

// ✅ Pure module-level function — not recreated inside renderItem on every cell recycle
// Smart image picker: handles array (mapped), object array (raw), or plain string
const getImageUri = (img: any): string => {
  if (Array.isArray(img)) {
    const target = img[2] || img[1] || img[0] || "";
    if (typeof target === "string") return target;
    let url = target?.url || target?.uri || "";
    if (url.includes("150x150")) url = url.replace("150x150", "500x500");
    return url;
  }
  if (typeof img === "string" && img) {
    // YouTube thumbnails carry their size in the URL (`=w60-h60`, `=s192`) or
    // are plain `i.ytimg.com/.../hqdefault.jpg` files. Never apply the
    // JioSaavn `-500x500.jpg` suffix to those — it produces a 404 and a blank
    // cover (this is what hid some "Mixed for you" artwork).
    if (/(ytimg\.com|googleusercontent\.com|ggpht\.com|youtube\.com)/.test(img)) {
      if (/=w\d+-h\d+/.test(img)) return img.replace(/=w\d+-h\d+/, "=w500-h500");
      if (/=s\d+/.test(img)) return img.replace(/=s\d+/, "=s500");
      return img;
    }
    if (/=w\d+-h\d+/.test(img)) return img.replace(/=w\d+-h\d+/, "=w500-h500");
    if (/=s\d+/.test(img)) return img.replace(/=s\d+/, "=s500");
    if (img.includes("50x50")) return img.replace("50x50", "500x500");
    if (img.includes("150x150")) return img.replace("150x150", "500x500");
    const base = img.split("?")[0].replace(/\.(jpg|jpeg|png)$/i, "");
    return `${base}-500x500.jpg`;
  }
  return "";
};

export default function TrendingSection({
  title,
  subtitle,
  data,
  type,
  onMorePress,
}: TrendingSectionProps): React.JSX.Element {
  const navigation = useNavigation<any>();
  const { height } = useWindowDimensions();
  const isShortScreen = height < 700;
  const cardSize = isShortScreen ? 110 : 135;
  const setCurrentTrack = usePlayerStore((state) => state.setCurrentTrack);
  const currentTrack = usePlayerStore((state) => state.currentTrack);
  const [failedImages, setFailedImages] = React.useState<Set<string>>(
    new Set(),
  );

  const handleImageError = React.useCallback((imageUrl: string) => {
    setFailedImages((prev) => new Set(prev).add(imageUrl));
  }, []);

  // ✅ Memoized — prevents recreation on every parent re-render (FlashList perf best practice)
  const renderItem = React.useCallback(
    ({ item }: { item: any }) => {
      // console.log("top play", item);
      let displayTitle = "";
      let displayImage = [];
      let displaySubtitle = "";
      let id = "";
      let route = "";
      let routeParamName = "";
      let isLoaded = null;
      let url = "";
      let artists = "";
      let itemType = "";
      let year = "";

      // Native YouTube items carry `artists: [{ name, id }]`; legacy items
      // carry `artistMap` / `artists.primary`.
      const extractedArtist =
        (Array.isArray(item.artists)
          ? item.artists.map((artist: any) => artist?.name).filter(Boolean).join(", ")
          : "") ||
        item.more_info?.artistMap?.primary_artists?.[0]?.name ||
        item.more_info?.artistMap?.artists?.[0]?.name ||
        item.artists?.primary?.[0]?.name ||
        item.artists?.[0]?.name ||
        (typeof item.artists === "string" ? item.artists : "") ||
        item.subtitle ||
        "";

      // Normalize different API structures
      if (type === "yt") {
        // Native YouTube Music item: `thumbnail`, `artists[]`, `type`.
        id = item?.id;
        url = item?.url || "";
        displayTitle = item?.title || item?.name;
        displayImage = item?.thumbnail || item?.image;
        displaySubtitle =
          item?.subtitle ||
          [item.type, extractedArtist].filter(Boolean).join(" • ");
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "trending") {
        id = item?.id;
        url = item?.url || item?.perma_url;
        displayTitle = item?.title || item?.name;
        displayImage = item?.image;
        displaySubtitle =
          item?.subtitle ||
          [item.type, extractedArtist].filter(Boolean).join(" • ");
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "playlists" || type === "playlist") {
        id = item.listid || item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item.image;
        displaySubtitle = item.subtitle || extractedArtist || "Playlist";
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (
        type === "dedicated_artist_playlist" ||
        type === "featured_artist_playlist"
      ) {
        id = item.listid || item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item.image;
        displaySubtitle = item.subtitle || extractedArtist || "Playlist";
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "albums") {
        id = item.id || item.albumid;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item?.image;
        displaySubtitle =
          item.subtitle ||
          [
            item.type
              ? item.type.charAt(0).toUpperCase() + item.type.slice(1)
              : "Album",

            extractedArtist,
          ]
            .filter(Boolean)
            .join(" • ");
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "charts") {
        id = item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item?.image;
        displaySubtitle = item.subtitle || "Chart";
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "single") {
        id = item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item?.image;
        displaySubtitle =
          item.subtitle ||
          ["Single", extractedArtist].filter(Boolean).join(" • ");
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "promo:vx:data:68") {
        id = item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item?.image;
        displaySubtitle = item?.subtitle || "Fresh Hits";
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "promo:vx:data:185") {
        id = item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item?.image;
        displaySubtitle = item?.subtitle || "Best of 90s";
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      } else if (type === "promo:vx:data:69") {
        id = item.id;
        url = item?.url || item?.perma_url;
        displayTitle = item.title || item.name;
        displayImage = item?.image;
        displaySubtitle = item?.subtitle || "Top K-pop ";
        artists = extractedArtist;
        itemType = item.type;
        year = item.year;
      }

      // Smart routing: detect album URLs vs playlist/featured URLs or explicit
      // types. YouTube Music has no `/album/` in its browse ids, so the item's
      // own `type` is the reliable signal there.
      const isAlbumUrl =
        url?.includes("/album/") ||
        itemType === "album" ||
        (item as any).type === "album";
      const isArtistUrl =
        url?.includes("/artist/") ||
        (type as any) === "artist" ||
        itemType === "artist";

      if (isArtistUrl) {
        route = "artist/[id]";
      } else if (isAlbumUrl) {
        route = "album-detail";
      } else {
        route = "playlist-detail";
      }

      // Pass BOTH id and url to be safe
      let navParams: any = {};
      if (route === "artist/[id]") {
        navParams = { id: id, url: url };
      } else if (route === "album-detail") {
        navParams = { albumId: id, albumUrl: url };
      } else {
        navParams = { playlistId: id, playlistUrl: url };
      }
      const isCurrent = currentTrack?.id === item.id;
      const handlePress = () => {
        if (itemType === "song" || itemType === "video") {
          const partialTrack = {
            id: id,
            name: displayTitle,
            image: displayImage,
            primaryArtists: artists || displaySubtitle,
            url: url,
            // Keep the native fields so the player can rebuild a full
            // SongDetail (artwork, album, artist page links).
            artists: Array.isArray(item.artists) ? item.artists : undefined,
            album: item.album,
            thumbnail: item.thumbnail,
            subtitle: item.subtitle,
            duration: item.duration,
            durationSeconds: item.durationSeconds,
            year: item.year,
          };
          setCurrentTrack(partialTrack as any);
        } else {
          if (route === "artist/[id]") {
            navigation.navigate("artist/[id]", navParams);
          } else {
            navigation.navigate(route, navParams);
          }
        }
      };
      // getImageUri is now a module-level pure function (above component)

      return (
        <Pressable
          style={[styles.card, { width: cardSize }]}
          onPress={handlePress}
        >
          <View
            style={[
              styles.imageContainer,
              {
                width: cardSize,
                height: cardSize,
                marginBottom: isShortScreen ? 6 : 10,
              },
            ]}
          >
            <Image
              source={
                getImageUri(displayImage)
                  ? { uri: getImageUri(displayImage) }
                  : defaultCover
              }
              style={styles.image}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
            {isCurrent && (
              <View style={styles.playingOverlay}>
                <PlayingIndicator />
              </View>
            )}
          </View>
          <Text
            style={styles.cardTitle}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {displayTitle}
          </Text>
          <Text
            style={[
              styles.description,
              isShortScreen && { fontSize: 11, lineHeight: 15 },
            ]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {displaySubtitle}
          </Text>
        </Pressable>
      );
    },
    [type, navigation, setCurrentTrack, failedImages, handleImageError],
  );

  if (!data || data.length === 0) return <></>;

  return (
    <View style={[styles.container, isShortScreen && { marginTop: 15 }]}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text
            style={[
              styles.title,
              isShortScreen && { fontSize: 18, lineHeight: 22 },
            ]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.subtitle,
                isShortScreen && { fontSize: 10, lineHeight: 14 },
              ]}
              numberOfLines={1}
              ellipsizeMode="tail"
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      <FlatList
        data={data}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        keyExtractor={(item: any, index: number) =>
          item.id || item.listid || item.albumid || index.toString()
        }
        renderItem={renderItem}
        removeClippedSubviews={true}
        maxToRenderPerBatch={5}
        updateCellsBatchingPeriod={100}
        initialNumToRender={5}
        windowSize={3}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 25,
  },

  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20, // Matches your Header padding
    marginBottom: 16,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    flexShrink: 1,
    color: "#FAFAFA",
    fontFamily: "sans-semibold",
    fontSize: 22,
    lineHeight: 28,
    includeFontPadding: false,
    // letterSpacing: -0.5,
  },
  subtitle: {
    color: "#A1A1AA",
    fontFamily: "sans-regular",
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.2,
    textTransform: "uppercase",
    includeFontPadding: false,
  },
  moreBtn: {
    color: "#AAAAAA",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 16,
    includeFontPadding: false,
    borderWidth: 1,
    borderColor: "#333",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  listContent: {
    paddingHorizontal: 20, // Makes the first item align with title
  },
  card: {
    width: 150, // Standard size for YT Music album cards
    marginRight: 16,
  },
  imageContainer: {
    width: 150,
    height: 150,
    borderRadius: 8, // YT Music uses smaller radius for albums (around 4-8px)
    overflow: "hidden",
    backgroundColor: "#1a1a1a",
    marginBottom: 10,
    // Subtle elevation for the "card" feel
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  playingOverlay: {
    height: "100%",
    width: "100%",
    position: "absolute",
    top: 0,
    left: 0,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
  },
  image: {
    flex: 1,
  },
  cardTitle: {
    color: "#FAFAFA",
    fontFamily: "sans-semibold",
    fontSize: 14,
    lineHeight: 18,
    includeFontPadding: false,
    marginBottom: 2,
  },
  description: {
    color: "#AAAAAA",
    fontFamily: "sans-regular",
    fontSize: 13,
    lineHeight: 18,
    includeFontPadding: false,
  },
});
