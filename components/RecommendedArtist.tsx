import { FlashList as OriginalFlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { useNavigation } from "expo-router";
import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";

interface RecommendedArtistProps {
  title?: string;
  subtitle?: string;
  data: any[];
}

export default function RecommendedArtist({
  title,
  subtitle,
  data,
}: RecommendedArtistProps): React.JSX.Element {
  const { height } = useWindowDimensions();
  const isShortScreen = height < 700;
  const cardSize = isShortScreen ? 88 : 105;
  const navigation = useNavigation<any>();

  if (!data || data.length === 0) return <></>;
  const renderItem = ({ item }: { item: any }) => {
    // console.log("item", JSON.stringify(item.image_url, null, 2));
    // Normalization logic for native YouTube artists and legacy artist objects
    const displayTitle = item.name || item.title || "";
    // Description can be followers or role or a generic label
    const displaySubtitle =
      item.subtitle || item.role || item.description || "Artist";

    // Smart image picker: handles native `thumbnail`, array (mapped), object
    // array (raw), or plain string. YouTube URLs are resized in place; the old
    // JioSaavn `-150x150.jpg` suffix must never be appended to them.
    const getImageUri = (img: any): string => {
      if (Array.isArray(img)) {
        const target = img[2] || img[1] || img[0] || "";
        if (typeof target === "string") return target;
        let url = target?.url || target?.uri || "";
        if (url.includes("150x150")) {
          url = url.replace("150x150", "500x500");
        }
        return url;
      }
      if (typeof img === "string" && img) {
        if (/(ytimg\.com|googleusercontent\.com|ggpht\.com|youtube\.com)/.test(img)) {
          if (/=w\d+-h\d+/.test(img)) return img.replace(/=w\d+-h\d+/, "=w500-h500");
          if (/=s\d+/.test(img)) return img.replace(/=s\d+/, "=s500");
          return img;
        }
        if (img.includes("50x50")) {
          return img.replace("50x50", "150x150");
        } else if (img.includes("150x150")) {
          return img;
        }
        const base = img.split("?")[0].replace(/\.(jpg|jpeg|png)$/i, "");
        return `${base}-150x150.jpg`;
      }
      return "";
    };

    const handlePress = () => {
      navigation.navigate("artist/[id]", {
        // YouTube channel ids start with `UC`; never coerce them to a number.
        id: String(item.browseId || item.id),
        url: item.url || item.perma_url,
      });
    };

    const imageUri = getImageUri(item.thumbnail || item.image_url || item.image);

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
              borderRadius: cardSize / 2,
              marginBottom: isShortScreen ? 6 : 10,
            },
          ]}
        >
          <Image
            source={{ uri: imageUri }}
            style={styles.image}
            contentFit="cover"
            transition={300}
          />
        </View>
        <View style={styles.textContainer}>
          <Text
            style={[
              styles.cardTitle,
              isShortScreen && { fontSize: 12, lineHeight: 15 },
            ]}
            numberOfLines={1}
          >
            {displayTitle}
          </Text>
          <Text
            style={[
              styles.description,
              isShortScreen && { fontSize: 10, lineHeight: 13 },
            ]}
            numberOfLines={1}
          >
            {displaySubtitle}
          </Text>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={[styles.container, isShortScreen && { marginTop: 16 }]}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text
            style={[styles.title, isShortScreen && { fontSize: 18 }]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {subtitle && (
            <Text
              style={[styles.subtitle, isShortScreen && { fontSize: 11 }]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          )}
        </View>
      </View>

      <OriginalFlashList
        data={data}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        keyExtractor={(item: any, index: number) => item.id || index.toString()}
        renderItem={renderItem}
        // estimatedItemSize={120}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginTop: 32,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  title: {
    color: "#FAFAFA",
    fontFamily: "sans-semibold",
    fontSize: 22,
    lineHeight: 28,
    includeFontPadding: false,
  },
  subtitle: {
    color: "#A1A1AA",
    fontFamily: "sans-regular",
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
    includeFontPadding: false,
  },
  moreBtn: {
    color: "#AAAAAA",
    fontSize: 12,
    fontWeight: "600",
    borderWidth: 1,
    borderColor: "#333",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
  },
  listContent: {
    paddingHorizontal: 20,
  },
  card: {
    width: 120,
    marginRight: 20,
    alignItems: "center",
  },
  imageContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    overflow: "hidden",
    backgroundColor: "#1a1a1a",
    marginBottom: 10,
    // Subtle shadow for depth
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    elevation: 5,
  },
  image: {
    flex: 1,
  },
  textContainer: {
    alignItems: "center",
    width: "100%",
  },
  cardTitle: {
    color: "#FAFAFA",
    fontFamily: "sans-medium",
    fontSize: 14,
    lineHeight: 18,
    textAlign: "center",
    marginBottom: 2,
    includeFontPadding: false,
  },
  description: {
    color: "#AAAAAA",
    fontFamily: "sans-light",
    fontSize: 12,
    lineHeight: 16,
    textAlign: "center",
    includeFontPadding: false,
  },
});
