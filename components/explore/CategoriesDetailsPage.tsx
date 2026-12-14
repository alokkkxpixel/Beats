import { useHomePreviews } from "@/src/hooks/useQueries";
import { usePlayerStore } from "@/src/store/usePlayerStore";
import { Ionicons } from "@expo/vector-icons";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const { width } = Dimensions.get("window");

// Handles array images (`[{url}]`), plain strings and YouTube thumbnails.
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

const imageOf = (item: any): string => getImageUri(item?.thumbnail || item?.image);

const artistsOf = (item: any): string => {
  if (Array.isArray(item?.artists)) {
    const names = item.artists.map((a: any) => a?.name).filter(Boolean).join(", ");
    if (names) return names;
  }
  return (
    item?.more_info?.artistMap?.artists?.[0]?.name ||
    item?.more_info?.artistMap?.primary?.[0]?.name ||
    item?.artists?.primary?.[0]?.name ||
    ""
  );
};

interface CategoriesDetailsPageProps {
  categoryType: string;
  title: string;
}

const CategoriesDetailsPage = ({
  categoryType,
  title,
}: CategoriesDetailsPageProps) => {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { data, isLoading } = useHomePreviews();
  const setCurrentTrack = usePlayerStore((state) => state.setCurrentTrack);

  const playItem = (item: any) => {
    setCurrentTrack({
      id: item.id,
      name: item.title || item.name,
      image: item.thumbnail || item.image,
      primaryArtists: item.subtitle || artistsOf(item),
      url: item.url,
      artists: Array.isArray(item.artists) ? item.artists : undefined,
      album: item.album,
      thumbnail: item.thumbnail,
      subtitle: item.subtitle,
      durationSeconds: item.durationSeconds,
      year: item.year,
    } as any);
  };

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="white" />
      </View>
    );
  }

  const renderHorizontalGrid = (
    dataList: any[],
    sectionTitle: string,
    isSquare: boolean = true,
  ) => {
    if (!dataList || dataList.length === 0) return null;
    const chunkedData = Array.from(
      { length: Math.ceil(dataList.length / 2) },
      (_, i) => dataList.slice(i * 2, i * 2 + 2),
    );
    // console.log(JSON.stringify(chunkedData[0], null, 2));
    return (
      <View style={styles.sectionContainer}>
        <View style={styles.sectionHeader}>
          <Text
            style={styles.sectionHeaderTitle}
            className="font-sans-semibold"
          >
            {sectionTitle}
          </Text>
          <Ionicons name="chevron-forward" size={20} color="#999" />
        </View>
        <View style={{ height: 420 }}>
          <FlatList
            data={chunkedData}
            horizontal
            showsHorizontalScrollIndicator={false}
            // estimatedItemSize={width * 0.45}
            contentContainerStyle={{ paddingHorizontal: 16 }}
            renderItem={({ item: columnItems }) => (
              <View style={{ marginRight: 16 }}>
                {columnItems.map((item: any) => (
                  <Pressable
                    key={item.id}
                    style={styles.gridCard}
                    onPress={() => {
                      if (item.type === "filter") {
                        router.push({
                          pathname: "/search-results",
                          params: { q: item.title },
                        });
                      } else if (item.type === "song") {
                        playItem(item);
                      } else {
                        router.push({
                          pathname:
                            item.type === "album"
                              ? "/album-detail"
                              : "/playlist-detail",
                          params: {
                            albumId: item.id,
                            playlistId: item.id,
                            albumUrl: item.url,
                            playlistUrl: item.url,
                          },
                        });
                      }
                    }}
                  >
                    <Image
                      source={{ uri: imageOf(item) }}
                      style={styles.gridImage}
                    />
                    <Text style={styles.gridTitle} numberOfLines={1}>
                      {item.title || item.name}
                    </Text>
                    <Text style={styles.gridSubtitle} numberOfLines={1}>
                      {[item.type, artistsOf(item) || item.subtitle]
                        .filter(Boolean)
                        .join(" • ")}
                    </Text>
                  </Pressable>
                ))}
              </View>
            )}
          />
        </View>
      </View>
    );
  };

  const renderSimpleSongsList = (dataList: any[], sectionTitle: string) => {
    if (!dataList || dataList.length === 0) return null;

    return (
      <View style={styles.sectionContainer}>
        <View style={styles.sectionHeader}>
          <Text
            style={styles.sectionHeaderTitle}
            className="font-sans-semibold"
          >
            {sectionTitle}
          </Text>
        </View>
        <FlashList
          data={dataList.slice(0, 12)}
          horizontal
          showsHorizontalScrollIndicator={false}
          // estimatedItemSize={160}
          contentContainerStyle={{ paddingHorizontal: 16 }}
          renderItem={({ item }) => (
            <Pressable
              style={styles.simpleCard}
              onPress={() => {
                if (item.type === "song") {
                  playItem(item);
                } else {
                  router.push({
                    pathname:
                      item.type === "album"
                        ? "/album-detail"
                        : "/playlist-detail",
                    params: {
                      albumId: item.id,
                      playlistId: item.id,
                      albumUrl: item.url,
                      playlistUrl: item.url,
                    },
                  });
                }
              }}
            >
              <Image
                source={{ uri: imageOf(item) }}
                style={styles.simpleImage}
              />
              <Text
                style={styles.simpleTitle}
                className="font-sans-semibold"
                numberOfLines={2}
              >
                {item.title || item.name}
              </Text>
              <Text style={styles.simpleSubtitle} numberOfLines={1}>
                {item.subtitle || artistsOf(item)}
              </Text>
            </Pressable>
          )}
        />
      </View>
    );
  };

  const getPageContent = () => {
    // Everything below is derived from the native YouTube home sections.
    const nativeSections = data?.sections ?? [];
    const allItems = nativeSections.flatMap((section) => section.items);
    const songSections = nativeSections.filter(
      (section) =>
        section.items.length > 0 &&
        section.items.every((item) => item.type === "song"),
    );
    const cardSections = nativeSections.filter(
      (section) => section.items.some((item) => item.type !== "song"),
    );
    const matching = (pattern: RegExp) =>
      nativeSections.filter((section) => pattern.test(section.title ?? ""));
    const filters = (data?.filters ?? []).map((filter) => ({
      id: filter,
      title: filter,
      type: "filter",
      subtitle: "",
      thumbnail: "",
      artists: [],
    }));

    switch (categoryType) {
      case "1": {
        // New Releases: song shelves first, then every card shelf.
        const singles = songSections[0]?.items ?? [];
        return (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 200 }}
          >
            {renderSimpleSongsList(
              singles.length ? singles : allItems.filter((i) => i.type === "song"),
              "New Singles",
            )}
            {cardSections.map((section) =>
              renderHorizontalGrid(section.items, section.title || "New Albums"),
            )}
          </ScrollView>
        );
      }
      case "2": {
        // Charts: the native trending/chart shelves.
        const charts = matching(/chart|trending/i);
        const shelves = charts.length ? charts : cardSections.slice(0, 3);
        return (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 160 }}
          >
            {shelves.map((section) =>
              renderHorizontalGrid(section.items, section.title || "Top Charts"),
            )}
          </ScrollView>
        );
      }
      case "3": {
        // Moods and Genres: the native filter chips.
        return (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 160 }}
          >
            {renderHorizontalGrid(filters as any[], "Moods & Genres")}
          </ScrollView>
        );
      }
      case "4": {
        // Podcasts: native shelves that mention podcasts/episodes.
        const podcasts = matching(/podcast|episode/i);
        return (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 160 }}
          >
            {podcasts.map((section) =>
              renderHorizontalGrid(section.items, section.title || "Podcasts"),
            )}
          </ScrollView>
        );
      }
      default:
        return null;
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color="white" />
        </Pressable>
        <Text style={styles.headerTitle}>{title}</Text>
      </View>
      <View style={{ flex: 1 }}>{getPageContent()}</View>
    </View>
  );
};

export default CategoriesDetailsPage;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#000",
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: "#000",
    justifyContent: "center",
    alignItems: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backButton: {
    marginRight: 16,
  },
  headerTitle: {
    color: "white",
    fontSize: 24,
    fontWeight: "bold",
  },
  sectionContainer: {
    marginTop: 20,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  sectionHeaderTitle: {
    color: "white",
    fontSize: 22,
    // fontWeight: "bold",
  },
  simpleCard: {
    width: 150,
    marginRight: 16,
  },
  simpleImage: {
    width: 150,
    height: 150,
    borderRadius: 8,
    marginBottom: 8,
  },
  simpleTitle: {
    color: "white",
    fontSize: 14,
    // fontWeight: "700",
    marginBottom: 2,
  },
  simpleSubtitle: {
    color: "#999",
    fontSize: 13,
  },
  gridCard: {
    width: width * 0.42,
    marginBottom: 20,
  },
  gridImage: {
    width: width * 0.42,
    height: width * 0.42,
    borderRadius: 8,
    marginBottom: 8,
  },
  gridTitle: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
  gridSubtitle: {
    color: "#999",
    fontSize: 12,
  },
});
