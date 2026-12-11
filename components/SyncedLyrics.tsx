/**
 * Apple-Music-style word-by-word lyrics.
 *
 * Each word is drawn twice: a dim base layer and a bright overlay clipped by an
 * animated width. The clip follows `charsSungAt`, which walks the word's
 * syllables rather than wiping evenly — Apple's TTML times each syllable, so
 * "e" is clipped and "nough" is held. A shared value is eased between the
 * player's progress ticks so the sweep stays smooth between updates.
 *
 * Only the active line is lit; the rest sit dimmed and slightly smaller, and
 * the list scrolls to keep the active line near the middle.
 */
import { useEffect, useMemo, useRef } from "react";
import {
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import type { LyricLine, LyricWord } from "../src/services/lyrics/types";

interface Props {
  lines: LyricLine[];
  positionMs: number;
  height: number;
  onSeek?: (ms: number) => void;
}

/** Worklet copy of `charsSungAt` — runs on the UI thread. */
function sungFraction(word: LyricWord, positionMs: number): number {
  "worklet";
  const length = word.text.length;
  if (length === 0) return 0;
  if (positionMs <= word.startMs) return 0;
  if (positionMs >= word.endMs) return 1;

  if (word.syllables.length === 0) {
    const span = Math.max(1, word.endMs - word.startMs);
    return Math.min(1, Math.max(0, (positionMs - word.startMs) / span));
  }

  for (let i = 0; i < word.syllables.length; i += 1) {
    const syllable = word.syllables[i];
    if (positionMs < syllable.startMs) return syllable.startChar / length;
    if (positionMs < syllable.endMs) {
      const span = Math.max(1, syllable.endMs - syllable.startMs);
      const through = (positionMs - syllable.startMs) / span;
      const chars =
        syllable.startChar + through * (syllable.endChar - syllable.startChar);
      return Math.min(1, Math.max(0, chars / length));
    }
  }
  return 1;
}

function Word({
  word,
  active,
  position,
}: {
  word: LyricWord;
  active: boolean;
  position: SharedValue<number>;
}) {
  const clip = useAnimatedStyle(() => {
    const fraction = active ? sungFraction(word, position.value) : 0;
    const percent = Math.min(100, Math.max(0, fraction * 100));
    return { width: `${percent}%` as `${number}%` };
  });

  return (
    <View style={styles.wordBox}>
      <Text
        style={[styles.wordBase, active ? styles.wordBaseActive : styles.wordBaseIdle]}
      >
        {word.text}
      </Text>
      {active ? (
        <Animated.View style={[styles.clip, clip]}>
          <Text
            numberOfLines={1}
            ellipsizeMode="clip"
            style={[styles.wordBase, styles.wordSung]}
          >
            {word.text}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

function Line({
  line,
  active,
  position,
  onSeek,
  onLayout,
}: {
  line: LyricLine;
  active: boolean;
  position: SharedValue<number>;
  onSeek?: (ms: number) => void;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  if (line.words.length === 0) {
    return (
      <Pressable onPress={() => onSeek?.(line.timeMs)} onLayout={onLayout}>
        <Text
          style={[
            styles.plainLine,
            active ? styles.plainLineActive : styles.plainLineIdle,
          ]}
        >
          {line.text}
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={() => onSeek?.(line.timeMs)}
      onLayout={onLayout}
      style={styles.lineRow}
    >
      <View style={styles.wordWrap}>
        {line.words.map((word, index) => (
          <Word
            key={`${index}-${word.text}`}
            word={word}
            active={active}
            position={position}
          />
        ))}
      </View>
      {active && line.background ? (
        <Text style={styles.background}>{line.background.text}</Text>
      ) : null}
    </Pressable>
  );
}

export function SyncedLyrics({ lines, positionMs, height, onSeek }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const offsets = useRef<Record<number, { y: number; height: number }>>({});
  const position = useSharedValue(positionMs);

  useEffect(() => {
    // Ease toward the next tick so the sweep does not step between updates.
    position.value = withTiming(positionMs + 180, {
      duration: 220,
      easing: Easing.linear,
    });
  }, [positionMs, position]);

  const activeIndex = useMemo(() => {
    let active = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (positionMs >= lines[i].timeMs) active = i;
      else break;
    }
    return active;
  }, [lines, positionMs]);

  useEffect(() => {
    const offset = offsets.current[activeIndex];
    if (!offset || !scrollRef.current) return;
    const target = Math.max(0, offset.y - height / 2 + offset.height / 2);
    scrollRef.current.scrollTo({ y: target, animated: true });
  }, [activeIndex, height]);

  return (
    <ScrollView
      ref={scrollRef}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingVertical: height / 2 }}
      style={{ height }}
    >
      {lines.map((line, index) => (
        <Line
          key={`${index}-${line.timeMs}`}
          line={line}
          active={index === activeIndex}
          position={position}
          onSeek={onSeek}
          onLayout={(event) => {
            offsets.current[index] = {
              y: event.nativeEvent.layout.y,
              height: event.nativeEvent.layout.height,
            };
          }}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  lineRow: { paddingVertical: 8, paddingHorizontal: 4 },
  wordWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline" },
  wordBox: { position: "relative", marginRight: 6 },
  clip: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    overflow: "hidden",
  },
  wordBase: {
    fontSize: 24,
    fontFamily: "sans-bold",
    lineHeight: 34,
    textAlign: "left",
  },
  wordBaseActive: { color: "#3f3f46" },
  wordBaseIdle: { color: "#3f3f46", opacity: 0.6 },
  wordSung: { color: "#ffffff" },
  plainLine: {
    fontSize: 22,
    fontFamily: "sans-medium",
    lineHeight: 32,
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  plainLineActive: { color: "#ffffff" },
  plainLineIdle: { color: "#52525b" },
  background: {
    marginTop: 2,
    marginLeft: 4,
    fontSize: 16,
    fontFamily: "sans-medium",
    color: "#71717a",
  },
});
