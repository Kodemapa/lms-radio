import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { G, Path } from 'react-native-svg';
import { AppBackdrop } from './AppBackdrop';
import { fonts, usePalette } from '../theme/tokens';

/** Matches apps/web/src/components/layout/page-loader.tsx ("solving" 2x2x2 isometric cubes). */
const EDGE = 22;
const HALF_W = +(EDGE * Math.cos(Math.PI / 6)).toFixed(2); // 19.05
const HALF_H = EDGE / 2; // 11
const VIEW_BOX = '-42 -26 84 96';
const LOOP_DURATION_MS = 3400;

const CUBES: ReadonlyArray<{ i: number; j: number; k: number; step: number }> = [
  { i: 0, j: 0, k: 0, step: 1 },
  { i: 1, j: 0, k: 0, step: 2 },
  { i: 0, j: 1, k: 0, step: 3 },
  { i: 0, j: 0, k: 1, step: 5 },
  { i: 1, j: 1, k: 0, step: 4 },
  { i: 1, j: 0, k: 1, step: 6 },
  { i: 0, j: 1, k: 1, step: 7 },
  { i: 1, j: 1, k: 1, step: 8 },
];

const TOP = `M0 0L${HALF_W} ${HALF_H}L0 ${2 * HALF_H}L${-HALF_W} ${HALF_H}Z`;
const LEFT = `M${-HALF_W} ${HALF_H}L0 ${2 * HALF_H}L0 ${2 * HALF_H + EDGE}L${-HALF_W} ${HALF_H + EDGE}Z`;
const RIGHT = `M${HALF_W} ${HALF_H}L0 ${2 * HALF_H}L0 ${2 * HALF_H + EDGE}L${HALF_W} ${HALF_H + EDGE}Z`;

/** Animated 2×2×2 isometric cube-solving loader matching desktop/web CubeLoader. */
export function CubeLoader({ size = 96 }: { size?: number }) {
  const palette = usePalette();
  const [reduceMotion, setReduceMotion] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (enabled) => {
      setReduceMotion(enabled);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(0.75);
      return;
    }
    progress.setValue(0);
    const anim = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: LOOP_DURATION_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    anim.start();
    return () => anim.stop();
  }, [progress, reduceMotion]);

  const rightFill = palette.dark ? '#282039' : '#f6f2fc';
  const dropOffset = Math.round(size * 0.31);

  const blockOpacity = reduceMotion
    ? 1
    : progress.interpolate({
        inputRange: [0, 0.86, 0.96, 1],
        outputRange: [1, 1, 0, 0],
      });

  const blockScale = reduceMotion
    ? 1
    : progress.interpolate({
        inputRange: [0, 0.6, 0.65, 0.71, 0.86, 0.96, 1],
        outputRange: [1, 1, 1.07, 1, 1, 0.92, 0.92],
      });

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width: size, height: size, position: 'relative' }}
    >
      <Animated.View
        style={[
          StyleSheet.absoluteFillObject,
          { opacity: blockOpacity, transform: [{ scale: blockScale }] },
        ]}
      >
        {CUBES.map(({ i, j, k, step }) => {
          const start = (step - 1) * 0.07;
          const mid = +(start + 0.06).toFixed(4);
          const end = +(start + 0.09).toFixed(4);

          const opacity = reduceMotion
            ? 1
            : step === 1
              ? progress.interpolate({
                  inputRange: [0, mid, end, 1],
                  outputRange: [0, 1, 1, 1],
                })
              : progress.interpolate({
                  inputRange: [0, start, mid, end, 1],
                  outputRange: [0, 0, 1, 1, 1],
                });

          const translateY = reduceMotion
            ? 0
            : step === 1
              ? progress.interpolate({
                  inputRange: [0, mid, end, 1],
                  outputRange: [-dropOffset, Math.round(dropOffset * 0.08), 0, 0],
                })
              : progress.interpolate({
                  inputRange: [0, start, mid, end, 1],
                  outputRange: [-dropOffset, -dropOffset, Math.round(dropOffset * 0.08), 0, 0],
                });

          const tx = ((i - j) * HALF_W).toFixed(2);
          const ty = (i + j) * HALF_H - k * EDGE;

          return (
            <Animated.View
              key={step}
              style={[
                StyleSheet.absoluteFillObject,
                { opacity, transform: [{ translateY }] },
              ]}
            >
              <Svg width={size} height={size} viewBox={VIEW_BOX}>
                <G transform={`translate(${tx} ${ty})`}>
                  <Path
                    d={LEFT}
                    fill={palette.card}
                    stroke={palette.primary}
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                  />
                  <Path
                    d={RIGHT}
                    fill={rightFill}
                    stroke={palette.primary}
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                  />
                  <Path
                    d={TOP}
                    fill={step === 8 ? palette.accent : palette.primaryLight}
                    stroke={palette.primary}
                    strokeWidth={1.6}
                    strokeLinejoin="round"
                  />
                </G>
              </Svg>
            </Animated.View>
          );
        })}
      </Animated.View>
    </View>
  );
}

/**
 * Centered global loader matching apps/web GlobalLoader (`page-loader.tsx`).
 * Can be rendered full-screen (as `LoadingView`) or as an absolute backdrop overlay.
 */
export function GlobalLoader({
  label = 'Loading…',
  overlay = false,
  style,
}: {
  label?: string;
  overlay?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const androidTop = Platform.OS === 'android' ? (RNStatusBar.currentHeight ?? 0) : 0;

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      style={[
        styles.root,
        overlay && styles.overlay,
        {
          backgroundColor: overlay
            ? palette.dark
              ? 'rgba(20, 16, 26, 0.90)'
              : 'rgba(247, 243, 250, 0.90)'
            : palette.background,
          paddingTop: Math.max(insets.top, androidTop) + 24,
          paddingBottom: insets.bottom + 24,
          paddingLeft: insets.left + 24,
          paddingRight: insets.right + 24,
        },
        style,
      ]}
    >
      {!overlay ? <AppBackdrop /> : null}
      <View style={styles.stack}>
        <CubeLoader size={96} />
        <Text style={[styles.label, { color: palette.mutedForeground }]}>{label}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 90,
  },
  stack: {
    alignItems: 'center',
    gap: 18,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
});
