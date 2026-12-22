import { type LiveClassStatus } from '@obgyn/types';
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { fonts, usePalette } from '../../theme/tokens';
import { STATUS_LABEL } from './liveText';

/** Status pill as on desktop: LIVE is red with a pulsing dot (still when reduce motion is on). */
export function LiveStatusBadge({ status }: { status: LiveClassStatus }) {
  const palette = usePalette();
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (status !== 'LIVE') return;
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || cancelled) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 0.3, duration: 700, useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [pulse, status]);

  const live = status === 'LIVE';
  const bg = live ? (palette.dark ? 'rgba(127, 29, 29, 0.4)' : '#fee2e2') : status === 'SCHEDULED' ? palette.primaryLight : palette.muted;
  const color = live ? (palette.dark ? '#fecaca' : '#991b1b') : status === 'SCHEDULED' ? palette.primary : palette.mutedForeground;

  return (
    <View style={[styles.pill, { backgroundColor: bg }]} accessibilityLabel={`Status: ${STATUS_LABEL[status]}`}>
      {live ? <Animated.View style={[styles.dot, { opacity: pulse }]} /> : null}
      <Text style={[styles.text, { color }, status === 'CANCELLED' ? styles.struck : null]}>{STATUS_LABEL[status]}</Text>
    </View>
  );
}

/** Small neutral pill (Webinar, course title, mock). */
export function LivePill({ label, tone = 'muted' }: { label: string; tone?: 'muted' | 'amber' }) {
  const palette = usePalette();
  const amber = tone === 'amber';
  return (
    <View
      style={[
        styles.pill,
        { backgroundColor: amber ? (palette.dark ? 'rgba(120, 53, 15, 0.4)' : '#fef3c7') : palette.muted },
      ]}
    >
      <Text style={[styles.text, { color: amber ? (palette.dark ? '#fef3c7' : '#78350f') : palette.mutedForeground }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    maxWidth: '100%',
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#dc2626' },
  text: { fontFamily: fonts.medium, fontSize: 12 },
  struck: { textDecorationLine: 'line-through' },
});
