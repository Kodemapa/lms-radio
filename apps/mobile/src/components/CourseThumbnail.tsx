import { Stethoscope } from 'lucide-react-native';
import React, { useId, useState } from 'react';
import { Image, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { publicFileUrl } from '../config/env';
import { radii, THUMBNAIL_GRADIENTS, usePalette } from '../theme/tokens';

function gradientIndex(slug: string): number {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % THUMBNAIL_GRADIENTS.length;
}

/**
 * Branded 16:9 course artwork matching apps/web/src/components/course/course-thumbnail.tsx.
 * Displays the uploaded cover photo when present and falls back to deterministic gradient artwork.
 */
export function CourseThumbnail({
  slug,
  title,
  thumbnailAssetId,
  categoryName,
  style,
  compact = false,
}: {
  slug: string;
  title: string;
  thumbnailAssetId: string | null | undefined;
  categoryName?: string | null;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const palette = usePalette();
  const gradId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [imgFailed, setImgFailed] = useState(false);

  if (thumbnailAssetId && !imgFailed) {
    return (
      <View style={[styles.wrap, { backgroundColor: palette.muted }, style]}>
        <Image
          source={{ uri: publicFileUrl(thumbnailAssetId) }}
          style={StyleSheet.absoluteFillObject}
          resizeMode="cover"
          onError={() => setImgFailed(true)}
        />
      </View>
    );
  }

  const [c1, c2, c3] = THUMBNAIL_GRADIENTS[gradientIndex(slug)] ?? ['#2f2340', '#6a52a3', '#b78bd6'];

  return (
    <View style={[styles.wrap, style]}>
      <Svg style={StyleSheet.absoluteFillObject} viewBox="0 0 160 90" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor={c1} />
            <Stop offset="55%" stopColor={c2} />
            <Stop offset="100%" stopColor={c3} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="160" height="90" fill={`url(#${gradId})`} />
        <Circle cx="136" cy="18" r="28" fill="#ffffff" fillOpacity={0.14} />
        <Circle cx="18" cy="82" r="22" fill="#ffffff" fillOpacity={0.1} />
      </Svg>

      <View style={[styles.overlay, compact && styles.overlayCompact]}>
        <View style={styles.pillRow}>
          <View style={styles.brandPill}>
            <Stethoscope size={compact ? 11 : 12} color="#ffffff" />
            <Text style={styles.brandText} numberOfLines={1}>
              {categoryName ?? 'GIFS e-LMS'}
            </Text>
          </View>
        </View>
        <Text
          style={[styles.fallbackTitle, compact && styles.fallbackTitleCompact]}
          numberOfLines={2}
        >
          {title}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    aspectRatio: 16 / 9,
    maxHeight: 240,
    borderRadius: radii.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  overlay: {
    flex: 1,
    padding: 14,
    justifyContent: 'space-between',
  },
  overlayCompact: {
    padding: 10,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderRadius: radii.pill,
    paddingHorizontal: 9,
    paddingVertical: 4,
    maxWidth: '80%',
  },
  brandText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  fallbackTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
    lineHeight: 21,
    textShadowColor: 'rgba(0,0,0,0.28)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  fallbackTitleCompact: {
    fontSize: 13,
    lineHeight: 17,
  },
});
