import { type CourseSummary } from '@obgyn/types';
import { ArrowUpRight, BookOpen, Clock, Heart, Star, Users } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { radii, usePalette } from '../theme/tokens';
import { formatDurationShort, formatPriceLabel } from '../utils/format';
import { CourseThumbnail } from './CourseThumbnail';
import { Badge, Card } from './ui';

/** Matches apps/web/src/components/course/course-card.tsx. */
export function CourseCard({
  course,
  onPress,
  wishlisted,
  onToggleWishlist,
}: {
  course: CourseSummary;
  onPress: () => void;
  wishlisted?: boolean;
  onToggleWishlist?: () => void;
}) {
  const palette = usePalette();
  const priceLabel = formatPriceLabel(course.price);

  return (
    <TouchableOpacity activeOpacity={0.88} onPress={onPress}>
      <Card style={styles.card}>
        <View style={styles.thumbWrap}>
          <CourseThumbnail
            slug={course.slug}
            title={course.title}
            thumbnailAssetId={course.thumbnailAssetId}
            categoryName={course.category?.name}
          />
          {onToggleWishlist ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
              onPress={onToggleWishlist}
              hitSlop={8}
              style={[
                styles.wishOverlayBtn,
                {
                  backgroundColor: palette.dark
                    ? 'rgba(33, 26, 41, 0.88)'
                    : 'rgba(255, 255, 255, 0.92)',
                  borderColor: palette.border,
                },
              ]}
            >
              <Heart
                size={16}
                color={wishlisted ? palette.destructive : palette.foreground}
                fill={wishlisted ? palette.destructive : 'transparent'}
              />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.rowBetween}>
          <View style={styles.badgesRow}>
            {course.category ? <Badge label={course.category.name} tone="primary" /> : null}
            <Badge label={course.level} />
          </View>
          {course.rating.average !== null ? (
            <View style={styles.ratingPill}>
              <Star size={13} color={palette.rating} fill={palette.rating} />
              <Text style={[styles.ratingText, { color: palette.foreground }]}>
                {course.rating.average.toFixed(1)}
              </Text>
              <Text style={[styles.metaText, { color: palette.mutedForeground }]}>
                ({course.rating.count})
              </Text>
            </View>
          ) : null}
        </View>

        <Text style={[styles.title, { color: palette.foreground }]} numberOfLines={2}>
          {course.title}
        </Text>
        <Text style={[styles.desc, { color: palette.mutedForeground }]} numberOfLines={2}>
          {course.shortDescription}
        </Text>

        {course.instructor ? (
          <Text style={[styles.instructorLine, { color: palette.mutedForeground }]} numberOfLines={1}>
            By{' '}
            <Text style={{ color: palette.foreground, fontWeight: '600' }}>
              {course.instructor.displayName}
            </Text>
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <BookOpen size={13} color={palette.mutedForeground} />
            <Text style={[styles.metaText, { color: palette.mutedForeground }]}>
              {course.lessonCount} lessons
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Clock size={13} color={palette.mutedForeground} />
            <Text style={[styles.metaText, { color: palette.mutedForeground }]}>
              {formatDurationShort(course.totalDurationSec)}
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Users size={13} color={palette.mutedForeground} />
            <Text style={[styles.metaText, { color: palette.mutedForeground }]}>
              {course.studentCount}
            </Text>
          </View>
        </View>

        <View style={[styles.footerRow, { borderTopColor: palette.border }]}>
          <View style={styles.priceWrap}>
            <Text
              style={[
                styles.priceText,
                { color: course.price.isFree ? palette.success : palette.foreground },
              ]}
            >
              {priceLabel}
            </Text>
            {!course.price.isFree && course.price.discountPricePaise !== null ? (
              <Badge label="Special offer" tone="accent" />
            ) : null}
          </View>
          <View style={[styles.arrowCircle, { backgroundColor: palette.secondary }]}>
            <ArrowUpRight size={16} color={palette.secondaryForeground} />
          </View>
        </View>
      </Card>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 10 },
  thumbWrap: { position: 'relative' },
  wishOverlayBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flexShrink: 1 },
  ratingPill: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  ratingText: { fontSize: 12, fontWeight: '800' },
  title: { fontSize: 16, fontWeight: '800', lineHeight: 22 },
  desc: { fontSize: 13, lineHeight: 18 },
  instructorLine: { fontSize: 12 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 2 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 12 },
  footerRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    marginTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  priceWrap: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, flexShrink: 1 },
  priceText: { fontSize: 15, fontWeight: '800' },
  arrowCircle: {
    width: 30,
    height: 30,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
