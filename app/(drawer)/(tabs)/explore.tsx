import ChevronIcon from "@/assets/app-icons/chevron-left.svg";
import Categories from "@/components/explore/Categories";
import Header from "@/components/Header";
import { useHomePreviews } from "@/src/hooks/useQueries";
import { usePlayerStore } from "@/src/store/usePlayerStore";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNetInfo } from "@react-native-community/netinfo";
import OfflineContent from "@/components/OfflineContent";

const { width } = Dimensions.get("window");

// Handles array image format [50x50, 150x150, 500x500], plain strings and
// YouTube thumbnails whose size lives in the URL query (`=w60-h60`, `=s192`).
const getImageUri = (img: any): string => {
  if (Array.isArray(img)) {
    const target = img[2] || img[1] || img[0] || "";
    return typeof target === "string" ? target : target?.url || "";
  }
  if (typeof img === "string" && img) {
    if (/=w\d+-h\d+/.test(img)) return img.replace(/=w\d+-h\d+/, "=w500-h500");
    if (/=s\d+/.test(img)) return img.replace(/=s\d+/, "=s500");
    return img;
  }
  return "";
};

export default function ExploreScreen() {
  const { width, height } = useWindowDimensions();
  const isShortScreen = height < 700;
  const insets = useSafeAreaInsets();
  const HEADER_HEIGHT = 54;
  const TOTAL_HEADER_HEIGHT = HEADER_HEIGHT + insets.top;

  const router = useRouter();
  const netInfo = useNetInfo();
  const isOffline =
    netInfo.isConnected === false ||
    (netInfo.isConnected !== null && netInfo.isInternetReachable === false);
  const { data, isLoading } = useHomePreviews();
  // The native feed exposes mood chips as plain strings and every shelf as
  // `sections`. Build the Explore rows straight from those.
  const moodsAndGenres = (data?.filters || []).map((filter) => ({
    id: filter,
    title: filter,
    image: "",
    url: "",
    isFilter: true,
  }));
  const releaseItems =
    data?.sections
      ?.flatMap((section) => section.items)
      .filter((item) => item.type === "album" || item.type === "playlist") ||
    data?.raw_new_releases ||
    [];

  const translateY = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const lastContentOffset = useSharedValue(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      const currentOffset = event.contentOffset.y;
      scrollY.value = currentOffset;
      const diff = currentOffset - lastContentOffset.value;

      if (currentOffset <= 0) {
        translateY.value = withTiming(0);
      } else {
        translateY.value = Math.max(
          -TOTAL_HEADER_HEIGHT,
          Math.min(0, translateY.value - diff),
        );
      }
      lastContentOffset.value = currentOffset;
    },
  });

  const headerAnimatedStyle = useAnimatedStyle(() => {
    const backgroundColor = interpolateColor(
      scrollY.value,
      [0, 50],
      ["transparent", "#000000"],
    );

    return {
      // transform: [{ translateY: translateY.value }],
      backgroundColor: backgroundColor,
      // opacity: interpolate(
      //   translateY.value,
      //   [-TOTAL_HEADER_HEIGHT, 0],
      //   [0, 1],
      //   Extrapolation.CLAMP,
      // ),
    };
  });

  const setCurrentTrack = usePlayerStore((state) => state.setCurrentTrack);

  const renderAlbumItem = ({ item }: { item: any }) => {
    const artistNames = Array.isArray(item.artists)
      ? item.artists.map((artist: any) => artist?.name).filter(Boolean).join(", ")
      : item.more_info?.artistMap?.artists?.[0]?.name ||
        item.more_info?.artistMap?.primary?.[0]?.name ||
        "";
    return (
      <Pressable
        onPress={async () => {
          if (item.type === "album") {
            router.push({
              pathname: "/album-detail",
              params: { albumId: item.id, albumUrl: item.url },
            });
          } else if (item.type === "playlist") {
            router.push({
              pathname: "/playlist-detail",
              params: { playlistId: item.id, playlistUrl: item.url },
            });
          } else if (item.type === "song") {
            setCurrentTrack({
              id: item.id,
              name: item.title,
              image: item.thumbnail || item.image,
              primaryArtists: item.subtitle || artistNames || "",
              url: item.url,
              artists: Array.isArray(item.artists) ? item.artists : undefined,
              album: item.album,
              thumbnail: item.thumbnail,
              subtitle: item.subtitle,
              durationSeconds: item.durationSeconds,
              year: item.year,
            } as any);
          }
        }}
        style={[
          styles.albumCard,
          { width: isShortScreen ? width * 0.38 : width * 0.45 },
        ]}
      >
        <Image
          source={{ uri: getImageUri(item.thumbnail || item.image) }}
          style={[styles.albumImage, isShortScreen && { marginBottom: 4 }]}
          contentFit="cover"
        />
        <Text
          style={[
            styles.albumTitle,
            isShortScreen && { fontSize: 12, lineHeight: 15 },
          ]}
          className="font-sans-medium"
          numberOfLines={1}
        >
          {item.title || item.name}
        </Text>
        <Text
          style={[
            styles.albumSubtitle,
            isShortScreen && { fontSize: 10, lineHeight: 13 },
          ]}
          className="capitalize font-sans-light"
          numberOfLines={2}
        >
          {item.subtitle || [item.type, artistNames].filter(Boolean).join(" • ")}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <Animated.View
        style={[
          styles.headerWrapper,
          headerAnimatedStyle,
          { height: TOTAL_HEADER_HEIGHT, paddingTop: insets.top },
        ]}
      >
        <Header title="Explore" />
      </Animated.View>

      {isOffline ? (
        <View style={{ flex: 1, paddingTop: TOTAL_HEADER_HEIGHT }}>
          <OfflineContent />
        </View>
      ) : isLoading ? (
        <View
          style={{
            flex: 1,
            backgroundColor: "#000",
            justifyContent: "center",
            alignItems: "center",
            paddingTop: TOTAL_HEADER_HEIGHT,
          }}
        >
          <ActivityIndicator size="large" color="white" />
        </View>
      ) : (
        <Animated.ScrollView
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingTop: TOTAL_HEADER_HEIGHT + 20,
            paddingBottom: 250,
          }}
        >
          {/* Category Grid */}
          <Categories />

          {/* New Albums Section */}
          <View
            style={[styles.sectionHeader, isShortScreen && { marginBottom: 10 }]}
          >
            <Text
              style={[styles.sectionTitle, { fontSize: isShortScreen ? 18 : 22 }]}
              className="font-sans-semibold"
            >
              New albums and singles
            </Text>
            <ChevronIcon
              width={20}
              height={20}
              fill="#999"
              style={{ transform: [{ rotate: "180deg" }] }}
            />
          </View>

          <View style={{ height: isShortScreen ? 200 : 240, marginBottom: 4 }}>
            <FlatList
              data={releaseItems}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16 }}
              keyExtractor={(item: any, index: number) =>
                item.id || item.listid || item.albumid || index.toString()
              }
              renderItem={renderAlbumItem}
              removeClippedSubviews={true}
              maxToRenderPerBatch={3}
              updateCellsBatchingPeriod={100}
              initialNumToRender={3}
              windowSize={3}
            />
          </View>

          {/* Moods and Genres Section */}
          <TopGenre
            title={
              data?.modules?.["promo:vx:data:76"]?.title || "Moods and genres"
            }
            subtitle={data?.modules?.["promo:vx:data:76"]?.subtitle}
            data={
              Array.from(
                {
                  length: Math.ceil(moodsAndGenres.length / 3),
                },
                (_, i) => moodsAndGenres.slice(i * 3, i * 3 + 3),
              ) || []
            }
          />
        </Animated.ScrollView>
      )}
    </View>
  );
}

export function TopGenre({
  title,
  subtitle,
  data,
}: {
  title: string;
  subtitle?: string;
  data: any[];
}) {
  const { width, height } = useWindowDimensions();
  const isShortScreen = height < 700;
  const router = useRouter();
  return (
    <View style={styles.container} className={isShortScreen ? "mt-1" : "mt-4"}>
      {/* Moods and Genres Section */}
      <View style={styles.sectionHeader}>
        <View>
          <Text
            style={[styles.sectionTitle, { fontSize: isShortScreen ? 18 : 22 }]}
            className="font-sans-medium"
          >
            {title || "Moods and genres"}
          </Text>
          {subtitle && (
            <Text
              style={[
                styles.sectionSubtitle,
                { fontSize: isShortScreen ? 11 : 13 },
              ]}
              className="font-sans-light text-gray-400"
            >
              {subtitle}
            </Text>
          )}
        </View>
        <ChevronIcon
          width={20}
          height={20}
          fill="#999"
          style={{ transform: [{ rotate: "180deg" }] }}
        />
      </View>

      <View style={{ height: isShortScreen ? 230 : 280, marginBottom: 0 }}>
        <FlashList
          data={data}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16 }}
          renderItem={({ item: columnItems }: { item: any[] }) => (
            <View style={{ marginRight: 12 }}>
              {columnItems?.map((mood: any) => (
                <Pressable
                  key={mood.id}
                  style={[
                    styles.moodItemRow,
                    {
                      width: width * 0.7,
                      padding: isShortScreen ? 6 : 8,
                      marginBottom: isShortScreen ? 6 : 8,
                    },
                  ]}
                  onPress={() => {
                    if (mood.isFilter) {
                      router.push({
                        pathname: "/search-results",
                        params: { q: mood.title },
                      });
                      return;
                    }
                    router.push({
                      pathname: "/playlist-detail",
                      params: { playlistId: mood.id, playlistUrl: mood.url },
                    });
                  }}
                >
                  {getImageUri(mood.image) ? (
                    <Image
                      source={{ uri: getImageUri(mood.image) }}
                      style={[
                        styles.moodRowImage,
                        {
                          width: isShortScreen ? 44 : 56,
                          height: isShortScreen ? 44 : 56,
                          borderRadius: isShortScreen ? 4 : 6,
                          marginRight: isShortScreen ? 8 : 12,
                        },
                      ]}
                    />
                  ) : (
                    <View
                      style={{
                        width: isShortScreen ? 44 : 56,
                        height: isShortScreen ? 44 : 56,
                        borderRadius: isShortScreen ? 4 : 6,
                        marginRight: isShortScreen ? 8 : 12,
                        backgroundColor: "#27272A",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ color: "#A1A1AA", fontSize: 18 }}>
                        {(mood.title || "?").charAt(0).toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <Text
                    style={[
                      styles.moodRowTitle,
                      isShortScreen && { fontSize: 13 },
                    ]}
                    className="font-sans-medium"
                    numberOfLines={1}
                  >
                    {mood.title}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        />
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "black",
  },
  headerWrapper: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    justifyContent: "center",
  },
  gridContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    paddingHorizontal: 16,
    justifyContent: "space-between",
    marginBottom: 32,
  },
  categoryCard: {
    width: (width - 44) / 2,
    height: 100,
    backgroundColor: "#1A1A1A",
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    justifyContent: "space-between",
  },
  iconContainer: {
    // opacity: 0.8,
  },
  categoryTitle: {
    color: "white",
    fontSize: 16,
    fontWeight: "600",
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  sectionTitle: {
    color: "white",
    fontSize: 22,
    // fontWeight: "bold",
  },
  sectionSubtitle: {
    color: "#999",
    fontSize: 13,
    marginTop: 2,
  },
  horizontalScroll: {
    paddingLeft: 16,
    paddingRight: 8,
    marginBottom: 32,
  },
  albumCard: {
    width: width * 0.45,
    marginRight: 16,
  },
  albumImage: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 8,
    marginBottom: 8,
  },
  albumTitle: {
    color: "white",
    fontSize: 14,
    // fontWeight: "600",
    marginBottom: 2,
  },
  albumSubtitle: {
    color: "#ccccccff",
    fontSize: 12,
  },
  moodItemRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1A1A1A",
    borderRadius: 8,
  },
  moodRowImage: {},
  moodRowTitle: {
    color: "white",
    fontSize: 15,
    // fontWeight: "600",
    flex: 1,
  },
  moodCard: {
    width: width * 0.4,
    height: 60,
    backgroundColor: "#1A1A1A",
    borderRadius: 8,
    marginRight: 12,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  moodAccent: {
    width: 6,
    height: "60%",
    borderRadius: 3,
    marginLeft: 12,
    marginRight: 12,
  },
  moodTitle: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
});
