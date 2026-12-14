import { FlashList } from "@shopify/flash-list";
import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { Ionicons } from "@expo/vector-icons";
import QuickPickRow from "./QuickPickRow";

// export default function QuickPicksSection(): React.JSX.Element {
//   const { width: screenWidth } = useWindowDimensions();
//   const railWidth = screenWidth - 20;
//   const columnWidth = Math.round(railWidth * 0.95);
//   const columnGap = 12;
//   const snapInterval = columnWidth + columnGap;

//   const snapOffsets = useMemo(
//     () => quickPickColumns.map((_, index) => index * snapInterval),
//     [snapInterval],
//   );

//   return (
//     <View style={styles.section}>
//       <View style={styles.header}>
//         <Text style={styles.heading}>Quick picks</Text>
//         <Pressable style={styles.playAllButton}>
//           <Text style={styles.playAllText}>Play all</Text>
//         </Pressable>
//       </View>

//       <FlatList
//         data={quickPickColumns}
//         horizontal
//         showsHorizontalScrollIndicator={false}
//         bounces={false}
//         snapToOffsets={snapOffsets}
//         decelerationRate={0.992}
//         contentContainerStyle={styles.contentContainer}
//         keyExtractor={(_, index) => `quick-column-${index}`}
//         renderItem={({ item, index }) => (
//           <View
//             style={[
//               styles.column,
//               { width: columnWidth },
//               index === quickPickColumns.length - 1 && styles.lastColumn,
//             ]}
//           >
//             {item.map((song) => (
//               <QuickPickRow key={song.id} item={song} />
//             ))}
//           </View>
//         )}
//       />
//     </View>
//   );
// }
interface QuickPicksSectionProps {
  /** Accepts both native YouTube songs and legacy `SongDetail` objects. */
  data?: any[];
  title?: string;
  subtitle?: string;
  onMorePress?: () => void;
}

const artistNamesOf = (item: any): string => {
  if (Array.isArray(item?.artists)) {
    const names = item.artists
      .map((artist: any) => artist?.name)
      .filter(Boolean)
      .join(", ");
    if (names) return names;
  }
  return (
    item?.artist ||
    item?.subtitle ||
    item?.artists?.primary?.[0]?.name ||
    item?.artists?.all?.[0]?.name ||
    "Unknown Artist"
  );
};

export default function QuickPicksSection({
  data,
  title = "Quick picks",
  subtitle = "",
  onMorePress,
}: QuickPicksSectionProps) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const isShortScreen = screenHeight < 700;
  // console.log("quick picks", data);
  const padding = 16;
  const columnGap = 12;
  const columnWidth = screenWidth * 0.9;
  const snapInterval = columnWidth + columnGap;

  // 1. Group the flat list into columns of 4
  const columns = React.useMemo(() => {
    if (!data || data.length === 0) return [];

    // Normalize and chunk. Native YouTube items use `thumbnail` and an
    // `artists` array; legacy items use `image`/`artistMap`.
    const normalized = data.map((item: any) => ({
      id: item.id,
      title: item.title || item.name,
      artist: artistNamesOf(item),
      artistId:
        item.artistId ||
        item.more_info?.artistMap?.primary_artists?.[0]?.id ||
        item.artists?.primary?.[0]?.id ||
        (Array.isArray(item.artists) ? item.artists[0]?.id : "") ||
        "",
      artistUrl:
        item.artistUrl ||
        item.more_info?.artistMap?.primary_artists?.[0]?.perma_url ||
        item.artists?.primary?.[0]?.url ||
        "",
      cover: item.thumbnail || item.image || item.cover,
      playCount: item.play_count || item.playCount,
      url: item.url || item.perma_url,
      album:
        (typeof item.album === "string" ? item.album : item.album?.name) ||
        item.more_info?.album,
      albumId:
        (typeof item.album === "object" ? item.album?.id : null) ||
        item.albumId ||
        item.more_info?.album_id,
      albumUrl: item.albumUrl || item.more_info?.album_url,
      // Native YouTube fields, kept for the player's SongDetail mapping.
      artists: Array.isArray(item.artists) ? item.artists : undefined,
      thumbnail: item.thumbnail,
      subtitle: item.subtitle,
      duration: item.duration,
      durationSeconds: item.durationSeconds,
      year: item.year,
    }));
    // console.log("normalized", normalized[2]?.title);
    const chunks = [];
    for (let i = 0; i < normalized.length; i += 4) {
      chunks.push(normalized.slice(i, i + 4));
    }
    return chunks;
  }, [data]);

  if (columns.length === 0) return <></>;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.headerTitleContainer}>
          <Text
            style={[
              styles.heading,
              isShortScreen && { fontSize: 18, lineHeight: 22 },
            ]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[
                styles.subtitle,
                isShortScreen && { fontSize: 11, lineHeight: 15 },
              ]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {onMorePress && (
          <Pressable style={styles.headerActions} onPress={onMorePress}>
            <View style={styles.playAllButton}>
              <Text style={styles.playAllText}>More</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color="#A1A1AA" />
          </Pressable>
        )}
        {/* <Pressable style={styles.headerActions} onPress={onMorePress}>
          <View style={styles.playAllButton}>
            <Text style={styles.playAllText}>
              {onMorePress && "More" }
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#A1A1AA" />
        </Pressable> */}
      </View>

      {/* Horizontal Rail */}
      <FlashList
        data={columns}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={snapInterval}
        snapToAlignment="start"
        decelerationRate="fast"
        contentContainerStyle={styles.contentContainer}
        keyExtractor={(_, index) => `quick-column-${index}`}
        renderItem={({ item }) => (
          <View
            style={[
              styles.column,
              { width: columnWidth, marginRight: columnGap },
            ]}
          >
            {item.map((song) => (
              <QuickPickRow key={song.id} item={song} />
            ))}
          </View>
        )}
      />
    </View>
  );
}

// const styles = StyleSheet.create({
//   section: {
//     marginTop: 24,
//   },
//   header: {
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "space-between",
//     paddingHorizontal: 16,
//     marginBottom: 12,
//   },
//   heading: {
//     color: "#FAFAFA",
//     fontSize: 22,
//     lineHeight: 28,
//     fontFamily: "sans-semibold",
//   },
//   playAllButton: {
//     height: 32,
//     paddingHorizontal: 12,
//     borderRadius: 16,
//     borderWidth: 1,
//     borderColor: "rgba(255,255,255,0.2)",
//     alignItems: "center",
//     justifyContent: "center",
//   },
//   playAllText: {
//     color: "#E4E4E7",
//     fontSize: 13,
//     lineHeight: 16,
//     fontFamily: "sans-medium",
//   },
//   contentContainer: {
//     paddingLeft: 20,
//     paddingRight: 20,
//     backgroundColor: "#18181B",
//     // transition: "all 0.3s ease",
//   },
//   column: {
//     marginRight: 0,
//   },
//   lastColumn: {
//     marginLeft: 0,
//   },
// });
const styles = StyleSheet.create({
  section: {
    marginTop: 18,
  },
  contentContainer: {
    paddingLeft: 16,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    marginBottom: 12,
  },

  headerTitleContainer: {
    flex: 1,
    gap: 2,
  },

  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },

  heading: {
    color: "#FAFAFA",
    fontFamily: "sans-medium",
    fontSize: 22,
    lineHeight: 28,
    includeFontPadding: false,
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

  playAllButton: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.05)",
  },

  playAllText: {
    color: "#E4E4E7",
    fontSize: 12,
    fontWeight: "600",
  },

  column: {},

  row: {
    flexDirection: "row",
    alignItems: "center",
    height: 64,
    marginBottom: 12,
  },

  cover: {
    width: 48,
    height: 48,
    borderRadius: 6,
    backgroundColor: "#333",
    marginRight: 12,
  },

  textContainer: {
    flex: 1,
  },

  title: {
    color: "#FAFAFA",
    fontSize: 15,
    fontWeight: "600",
  },

  artist: {
    color: "#A1A1AA",
    fontSize: 12,
    marginTop: 2,
  },

  menu: {
    color: "#A1A1AA",
    fontSize: 18,
    marginLeft: 12,
  },
});
