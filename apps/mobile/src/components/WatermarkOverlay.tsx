import { type WatermarkPayload } from '@obgyn/types';
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

const POSITIONS = [
  { top: 0.14, left: 0.08 },
  { top: 0.34, left: 0.32 },
  { top: 0.56, left: 0.12 },
  { top: 0.72, left: 0.38 },
  { top: 0.24, left: 0.42 },
  { top: 0.48, left: 0.2 },
] as const;

/**
 * CLAUDE.md rule 3: dynamic user watermark (name/ID/session, moving) over every protected view.
 */
export function WatermarkOverlay({ watermark }: { watermark: WatermarkPayload }) {
  const stepRef = useRef(0);
  const animX = useRef(new Animated.Value(20)).current;
  const animY = useRef(new Animated.Value(24)).current;
  const boxRef = useRef({ width: 320, height: 220 });

  useEffect(() => {
    const move = () => {
      const idx = stepRef.current % POSITIONS.length;
      stepRef.current += 1;
      const pos = POSITIONS[idx] ?? POSITIONS[0];
      const targetX = Math.max(12, Math.round(boxRef.current.width * pos.left));
      const targetY = Math.max(12, Math.round(boxRef.current.height * pos.top));
      Animated.parallel([
        Animated.timing(animX, { toValue: targetX, duration: 900, useNativeDriver: true }),
        Animated.timing(animY, { toValue: targetY, duration: 900, useNativeDriver: true }),
      ]).start();
    };
    move();
    const timer = setInterval(move, 7000);
    return () => clearInterval(timer);
  }, [animX, animY]);

  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        if (width > 0 && height > 0) boxRef.current = { width, height };
      }}
    >
      <Animated.View
        style={[
          styles.badge,
          {
            transform: [
              { translateX: animX },
              { translateY: animY },
              { rotate: '-14deg' },
            ],
          },
        ]}
      >
        <Text style={styles.primary} numberOfLines={1}>
          {watermark.displayName}
        </Text>
        <Text style={styles.secondary} numberOfLines={1}>
          {`u:${watermark.userRef} · s:${watermark.sessionRef}`}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(15, 11, 19, 0.34)',
  },
  primary: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 11,
    fontWeight: '700',
  },
  secondary: {
    color: 'rgba(255, 255, 255, 0.58)',
    fontSize: 10,
    fontWeight: '500',
  },
});
