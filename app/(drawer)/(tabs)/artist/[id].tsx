import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";

import ArrowLeft from "@/assets/app-icons/back-arrow.svg";
import { default as Search } from "@/assets/app-icons/search.svg";

import React from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import QuickPicksSection from "@/components/home/QuickPicksSection";
import TrendingSection from "@/components/home/TrendingSection";
import RecommendedArtist from "@/components/RecommendedArtist";
import { useArtistNative } from "@/src/hooks/useQueries";
import { decodeHtmlEntities } from "@/src/utils/transform";
import { FlashList } from "@shopify/flash-list";

const AnimatedFlashList: any = Animated.createAnimatedComponent(
  FlashList as any,
);

/**
 * One row on the artist page. YouTube Music artist pages are just an immersive
 * header plus shelves; we keep the same order and let each shelf's item kinds
 * decide whether it is a song list, a card carousel or an artist carousel.
 */
type ArtistRow =
  | {
      id: string;
      kind: "quickPicks";
      title: string;
      subtitle?: string;
      data: any[];
    }
  | {
      id: string;
      kind: "trending";
      title: string;
      subtitle?: string;
      data: any[];
    }
  | {
      id: string;
      kind: "artists";
      title: string;
      subtitle?: string;
      data: any[];
    }
  | { id: string; kind: "about"; title: string; text: string };

const getImageUri = (img: any): string => {
  let imageUrl = "";

  if (Array.isArray(img)) {
    const target = img[2] || img[1] || img[0] || "";
    if (typeof target === "string") imageUrl = target;
    else imageUrl = target?.url || target?.uri || "";
  } else if (typeof img === "string") {
    imageUrl = img;
  }

  if (!imageUrl) return "";

  // YouTube artwork already carries its own sizing. Only bump small variants;
  // appending JioSaavn's `-500x500.jpg` to a YouTube URL returns a 404.
  if (/(ytimg\.com|googleusercontent\.com|ggpht\.com|youtube\.com)/.test(imageUrl)) {
    if (/=w\d+-h\d+/.test(imageUrl)) {
      return imageUrl.replace(/=w\d+-h\d+/, "=w1440-h600");
    }
    if (/=s\d+/.test(imageUrl)) {
      return imageUrl.replace(/=s\d+/, "=s720");
    }
    return imageUrl;
  }

  if (imageUrl.includes("150x150")) {
    imageUrl = imageUrl.replace("150x150", "500x500");
  } else if (imageUrl.includes("50x50")) {
    imageUrl = imageUrl.replace("50x50", "500x500");
  }

  return imageUrl;
};

const isPlayable = (item: any) =>
  item?.type === "song" || item?.type === "video";

export default function ArtistScreen() {
  const { width, height } = useWindowDimensions();
  // Artist artwork is a wide hero banner, not a square cover. Cap the height
  // so the banner is not cropped into a tall portrait and the shelves stay
  // visible sooner, like YouTube Music.
  const imageHeight = Math.min(height * 0.45, width * 0.62);
  const { id, url } = useLocalSearchParams<{ id: string; url: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollY = useSharedValue(0);
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const {
    data,
    isLoading,
    refetch: refetchArtist,
  } = useArtistNative(id, url);

  const artist = data?.artist;

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollY.value = event.contentOffset.y;
    },
  });

  const headerAnimatedStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      scrollY.value,
      [imageHeight - 100, imageHeight - 50],
      [0, 1],
      Extrapolation.CLAMP,
    );

    return {
      opacity,
      backgroundColor: "#050505",
      paddingTop: insets.top,
      height: insets.top + 50,
    };
  });

  const imageAnimatedStyle = useAnimatedStyle(() => {
    const scale = interpolate(
      scrollY.value,
      [-100, 0],
      [1.2, 1],
      Extrapolation.CLAMP,
    );
    const translateY = interpolate(
      scrollY.value,
      [0, imageHeight],
      [0, -50],
      Extrapolation.CLAMP,
    );

    return {
      transform: [{ scale }, { translateY }],
    };
  });

  const handleRefresh = React.useCallback(async () => {
    setIsRefreshing(true);

    try {
      await refetchArtist();
    } finally {
      setIsRefreshing(false);
    }
  }, [refetchArtist]);

  /**
   * Build the page from the raw InnerTube shelves. Nothing here invents
   * content: every row, title, subtitle and item comes from the artist browse
   * response. Song/video shelves become the same QuickPicks/Trending rows the
   * home feed uses; artist shelves reuse the circular artist carousel.
   */
  const rows = React.useMemo<ArtistRow[]>(() => {
    const out: ArtistRow[] = [];
    const sections = artist?.sections ?? [];

    sections.forEach((section: any, index: number) => {
      const all: any[] = Array.isArray(section?.items) ? section.items : [];
      if (all.length === 0) return;

      const playable = all.filter(isPlayable);
      const collections = all.filter(
        (item) => item?.type === "album" || item?.type === "playlist",
      );
      const artists = all.filter((item) => item?.type === "artist");

      const title = section?.title || "";
      const subtitle = section?.subtitle ?? undefined;
      const isTopSongs = /top songs|popular/i.test(title);

      if (playable.length > 0) {
        // YouTube's "Top songs" shelf is a list; its "Videos" / "Live
        // performances" shelves are horizontal cards. Use the title to keep
        // the same presentation instead of flattening everything to one style.
        out.push({
          id: `yt-playable-${index}`,
          kind: isTopSongs ? "quickPicks" : "trending",
          title: title || "Top songs",
          subtitle,
          data: playable,
        });
      }

      if (collections.length > 0) {
        out.push({
          id: `yt-collections-${index}`,
          kind: "trending",
          title: title || "Albums",
          subtitle,
          data: collections,
        });
      }

      if (artists.length > 0) {
        out.push({
          id: `yt-artists-${index}`,
          kind: "artists",
          title: title || "Fans might also like",
          subtitle,
          data: artists,
        });
      }
    });

    if (artist?.description) {
      out.push({
        id: "artist-about",
        kind: "about",
        title: "About",
        text: artist.description,
      });
    }

    return out;
  }, [artist]);

  const renderSectionItem = React.useCallback(
    ({ item }: { item: ArtistRow }) => {
      if (item.kind === "quickPicks") {
        return (
          <View style={styles.sectionWrapper}>
            <QuickPicksSection
              data={item.data}
              title={item.title}
              subtitle={item.subtitle}
            />
          </View>
        );
      }

      if (item.kind === "trending") {
        return (
          <TrendingSection
            title={item.title}
            subtitle={item.subtitle}
            data={item.data}
            type="yt"
          />
        );
      }

      if (item.kind === "artists") {
        return (
          <RecommendedArtist
            title={item.title}
            subtitle={item.subtitle}
            data={item.data}
          />
        );
      }

      return (
        <View style={styles.aboutSection}>
          <Text style={styles.aboutTitle}>{item.title}</Text>
          <Text style={styles.aboutText}>{decodeHtmlEntities(item.text)}</Text>
        </View>
      );
    },
    [],
  );

  const headerView = React.useMemo(() => {
    const artistImage = getImageUri(artist?.thumbnail);
    const audience = [
      artist?.monthlyListeners,
      artist?.subscribers ? `${artist.subscribers} subscribers` : null,
    ]
      .filter(Boolean)
      .join(" • ");

    return (
      <View style={[styles.headerContent, { height: imageHeight }]}>
        <Animated.View
          style={[
            styles.imageContainer,
            { height: imageHeight },
            imageAnimatedStyle,
          ]}
        >
          {artistImage ? (
            <Image
              source={{ uri: artistImage }}
              style={styles.artistImage}
              contentFit="cover"
            />
          ) : null}
          <LinearGradient
            colors={["transparent", "rgba(0, 0, 0, 0.6)", "#050505"]}
            locations={[0, 0.7, 1]}
            style={styles.gradient}
          />
        </Animated.View>

        <View style={styles.infoContainer}>
          <Text
            style={[
              styles.artistName,
              {
                fontSize: Math.min(width * 0.12, 44),
                lineHeight: Math.min(width * 0.12, 44) + 4,
              },
            ]}
            numberOfLines={2}
          >
            {decodeHtmlEntities(artist?.name || "")}
          </Text>

          <Text style={styles.audienceText}>{audience}</Text>
        </View>
      </View>
    );
  }, [artist, width, imageHeight, imageAnimatedStyle]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#fff" />
      </View>
    );
  }

  if (!artist || data?.ok === false) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.errorText}>Artist details not available</Text>
        <Pressable
          onPress={() => router.back()}
          style={[styles.topBarIcon, { backgroundColor: "#333" }]}
        >
          <ArrowLeft width={24} height={24} />
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" translucent />

      <View style={[styles.topBar, { top: insets.top }]}>
        <Pressable onPress={() => router.back()} style={styles.topBarIcon}>
          <ArrowLeft width={22} height={22} />
        </Pressable>
        <View style={styles.topBarRight}>
          <Pressable
            style={styles.topBarIcon}
            onPress={() => router.push("/search")}
          >
            <Search width={22} height={22} />
          </Pressable>
        </View>
      </View>

      <Animated.View style={[styles.stickyHeader, headerAnimatedStyle]}>
        <Text style={styles.stickyHeaderTitle} numberOfLines={1}>
          {decodeHtmlEntities(artist?.name || "")}
        </Text>
      </Animated.View>

      <AnimatedFlashList
        data={rows}
        estimatedItemSize={260}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            progressViewOffset={insets.top + 60}
            tintColor="#ffffff"
            colors={["#ffffff"]}
            progressBackgroundColor="#050505"
          />
        }
        ListHeaderComponent={headerView}
        keyExtractor={(item: ArtistRow) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 200 }}
        renderItem={renderSectionItem}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#050505",
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: "#050505",
    justifyContent: "center",
    alignItems: "center",
  },
  errorText: {
    color: "#fff",
    marginBottom: 20,
    fontSize: 16,
  },
  topBar: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    height: 50,
    alignItems: "center",
  },
  topBarRight: {
    flexDirection: "row",
    gap: 20,
  },
  topBarIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(0,0,0,0.2)",
    justifyContent: "center",
    alignItems: "center",
  },
  stickyHeader: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 5,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 110,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(255,255,255,0.1)",
  },
  stickyHeaderTitle: {
    color: "#fff",
    fontSize: 18,
    fontFamily: "sans-bold",
    textAlign: "center",
  },
  headerContent: {},
  imageContainer: {
    width: "100%",
    position: "absolute",
  },
  artistImage: {
    width: "100%",
    height: "100%",
  },
  gradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: "100%",
  },
  infoContainer: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 25,
  },
  artistName: {
    color: "#fff",
    fontSize: 52,
    fontFamily: "sans-extrabold",
    lineHeight: 56,
    letterSpacing: -1,
    marginBottom: 8,
  },
  audienceText: {
    flex: 1,
    color: "rgba(255,255,255,0.7)",
    fontFamily: "sans-medium",
    fontSize: 13,
    lineHeight: 18,
  },
  sectionWrapper: {
    marginTop: -20,
  },
  aboutSection: {
    marginTop: 28,
    paddingHorizontal: 20,
  },
  aboutTitle: {
    color: "#FAFAFA",
    fontFamily: "sans-semibold",
    fontSize: 22,
    lineHeight: 28,
    marginBottom: 10,
    includeFontPadding: false,
  },
  aboutText: {
    color: "#A1A1AA",
    fontFamily: "sans-regular",
    fontSize: 14,
    lineHeight: 21,
    includeFontPadding: false,
  },
});
