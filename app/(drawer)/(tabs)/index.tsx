import QuickPicksSection from "@/components/home/QuickPicksSection";
import TrendingSection from "@/components/home/TrendingSection";
import { useHomePreviews } from "@/src/hooks/useQueries";
import { FlashList } from "@shopify/flash-list";
import { useQueryClient } from "@tanstack/react-query";
import { StatusBar } from "expo-status-bar";
import React from "react";
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import Header from "@/components/Header";
import OfflineContent from "@/components/OfflineContent";
import { useNetInfo } from "@react-native-community/netinfo";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";

const AnimatedFlashList = Animated.createAnimatedComponent(FlashList) as any;

export default function Index() {
  const { height } = useWindowDimensions();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const HEADER_HEIGHT = 54;
  const TOTAL_HEADER_HEIGHT = HEADER_HEIGHT + insets.top;
  const netInfo = useNetInfo();
  const isOffline =
    netInfo.isConnected === false ||
    (netInfo.isConnected !== null && netInfo.isInternetReachable === false);
  const [isRefreshing, setIsRefreshing] = React.useState(false);

  const translateY = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const lastContentOffset = useSharedValue(0);

  // 1. Fetch the native YouTube Music home feed. Every shelf comes from
  // InnerTube; nothing on this screen is a hardcoded row.
  const { data, isLoading, refetch: refetchHomePreviews } = useHomePreviews();
  // Time-based background logic
  const getBackgroundData = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 16) {
      return {
        image: require("../../../assets/images/morning_default_image.png"),
        greeting: "Good Morning",
      };
    } else if (hour >= 16 && hour < 20) {
      return {
        greeting: "Good Evening",
      };
    } else {
      return {
        // image: require("../../../assets/images/morning_default_image.png"),

        greeting: "Good Night",
      };
    }
  };

  const { image: bgImage, greeting } = getBackgroundData();

  const handleRefresh = React.useCallback(async () => {
    setIsRefreshing(true);

    try {
      await queryClient.invalidateQueries({ queryKey: ["home-previews"] });
      await refetchHomePreviews();
    } finally {
      setIsRefreshing(false);
    }
  }, [queryClient, refetchHomePreviews]);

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

  const glowAnimatedStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.value, [0, 50], [1, 0], Extrapolation.CLAMP),
  }));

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

  // Fix: Hooks must run before any conditional return
  const sections = React.useMemo(() => {
    type HomeRow = {
      id: string;
      title: string;
      subtitle?: string;
      type: "quickPicks" | "trending";
      data: any[];
    };
    const rows: HomeRow[] = [];

    const nativeSections = Array.isArray(data?.sections) ? data.sections : [];
    nativeSections.forEach((section: any, index: number) => {
      const all: any[] = Array.isArray(section?.items) ? section.items : [];
      if (all.length === 0) return;

      const songs = all.filter(
        (item) => item?.type === "song" || item?.type === "video",
      );
      const collections = all.filter(
        (item) => item?.type !== "song" && item?.type !== "video",
      );

      const subtitle = section?.subtitle ?? undefined;
      const title = section?.title ?? "";

      // Shelves are homogeneous in practice; for a mixed shelf render the
      // larger group first so YouTube's ordering is preserved.
      const groups = [
        {
          type: "quickPicks" as const,
          data: songs,
          title: title || "Quick picks",
        },
        {
          type: "trending" as const,
          data: collections,
          title: title || "Recommended",
        },
      ].filter((group) => group.data.length > 0);

      if (songs.length < collections.length) groups.reverse();

      groups.forEach((group) => {
        rows.push({
          id: `yt-${group.type}-${index}`,
          title: group.title,
          subtitle,
          type: group.type,
          data: group.data,
        });
      });
    });

    return rows;
  }, [data]);

  // Loading State is handled inline below to keep the header and background visible

  return (
    <View style={[styles.container, { backgroundColor: "" }]}>
      <StatusBar style="light" />

      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          glowAnimatedStyle,
          { backgroundColor: "#050505" },
        ]}
      >
        <Image
          source={bgImage}
          style={{
            width: "100%",
            height: height * 0.6,
            position: "absolute",
            top: 0,
          }}
          contentFit="cover"
          blurRadius={0}
        />
        <LinearGradient
          colors={[
            "rgba(0, 0, 0, 0.6)",
            "rgba(0, 0, 0, 0.7)",
            "rgba(5, 5, 5, 0.8)",
            "#050505",
          ]}
          locations={[0, 0.4, 0.7, 1]}
          style={{
            width: "100%",
            height: height * 0.65,
            position: "absolute",
            top: 0,
          }}
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.headerWrapper,
          headerAnimatedStyle,
          { height: TOTAL_HEADER_HEIGHT, paddingTop: insets.top },
        ]}
      >
        <Header title="Beats" />
      </Animated.View>

      {isOffline ? (
        <View
          style={{
            flex: 1,
            paddingTop: TOTAL_HEADER_HEIGHT,
          }}
        >
          <OfflineContent />
        </View>
      ) : isLoading || !data ? (
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            paddingTop: TOTAL_HEADER_HEIGHT,
          }}
        >
          <ActivityIndicator size="large" color="white" />
        </View>
      ) : (
        <AnimatedFlashList
          data={sections}
          estimatedItemSize={280}
          onScroll={scrollHandler}
          scrollEventThrottle={16}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              progressViewOffset={TOTAL_HEADER_HEIGHT}
              tintColor="#ffffff"
              colors={["#050505"]}
              progressBackgroundColor="#fff"
            />
          }
          showsVerticalScrollIndicator={false}
          keyExtractor={(item: any) => item.id}
          getItemType={(item: any) => item.type}
          drawDistance={400}
          removeClippedSubviews={true}
          contentContainerStyle={{
            paddingTop: TOTAL_HEADER_HEIGHT,
            paddingBottom: 250,
          }}
          renderItem={({ item }: any) => {
            if (item.type === "quickPicks") {
              return (
                <QuickPicksSection
                  data={item.data}
                  title={item.title}
                  subtitle={item.subtitle}
                />
              );
            }
            return (
              <TrendingSection
                title={item.title}
                subtitle={item.subtitle}
                data={item.data}
                type="yt"
              />
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerWrapper: {
    // backgroundColor: "#000",
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
    justifyContent: "center",
  },
});
