import {
  effectivePricePaise,
  formatInr,
  type CourseDetail,
  type LiveClassSummary,
  type ReviewList,
} from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { useVideoPlayer } from 'expo-video';
import { StatusBar } from 'expo-status-bar';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Globe,
  Heart,
  Lock,
  MessageSquare,
  Play,
  Radio,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react-native';
import React, { useCallback, useMemo, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ApiError } from '../../api/client';
import { catalogueApi, learningApi, mediaApi, userApi } from '../../api/endpoints';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import { ProtectedVideoStage } from '../../components/ProtectedVideoStage';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  LoadingView,
  Screen,
} from '../../components/ui';
import { publicFileUrl } from '../../config/env';
import { type AppStackParamList } from '../../navigation/types';
import { fonts, radii, typography, usePalette } from '../../theme/tokens';
import { formatDateTime, formatDurationShort, formatPriceLabel } from '../../utils/format';
import { toast } from '../../components/Toast';

type Props = NativeStackScreenProps<AppStackParamList, 'CourseDetail'>;
type DetailTab = 'overview' | 'curriculum' | 'instructor' | 'reviews';

export function CourseDetailScreen({ route, navigation }: Props) {
  const { slug } = route.params;
  const palette = usePalette();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [enrolled, setEnrolled] = useState(false);
  const [paymentRequired, setPaymentRequired] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const [reviews, setReviews] = useState<ReviewList | null>(null);
  const [openClasses, setOpenClasses] = useState<LiveClassSummary[]>([]);
  const [entrancePassed, setEntrancePassed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Review editor state
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState('');
  const [savingReview, setSavingReview] = useState(false);

  // Preview clip modal state
  const [previewUri, setPreviewUri] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [detail, enrollStatus, wishIds, rev, live] = await Promise.all([
        catalogueApi.courseDetail(slug),
        catalogueApi.enrollmentStatus(slug).catch(() => ({ enrolled: false, paymentRequired: false })),
        userApi.wishlistIds().catch(() => [] as string[]),
        catalogueApi.reviews(slug).catch(() => null),
        catalogueApi.openLiveClasses(slug).catch(() => ({ items: [] })),
      ]);
      setCourse(detail);
      setEnrolled(enrollStatus.enrolled);
      setPaymentRequired(enrollStatus.paymentRequired);
      setWishlisted(wishIds.includes(detail.id));
      setReviews(rev);
      const mine = rev?.items.find((r) => r.mine);
      if (mine) {
        setRatingInput(mine.rating);
        setCommentInput(mine.comment ?? '');
      }
      setOpenClasses(live.items);
      if (detail.entranceTest) {
        const ent = await learningApi.entranceStatus(slug).catch(() => null);
        setEntrancePassed(ent?.passed ?? false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load course.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const toggleWishlist = async () => {
    if (!course) return;
    const next = !wishlisted;
    setWishlisted(next);
    try {
      if (next) await userApi.addToWishlist(course.id);
      else await userApi.removeFromWishlist(course.id);
      if (next) toast.success('Added to your wishlist.');
      else toast.success('Removed from your wishlist.');
    } catch {
      setWishlisted(!next);
      toast.error('Something went wrong. Please try again.');
    }
  };

  const handleEnroll = async () => {
    if (!course) return;
    if (course.entranceTest && !entrancePassed) {
      navigation.navigate('EntranceTest', { slug: course.slug, title: course.title });
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await catalogueApi.enrollFree(course.slug);
      setEnrolled(true);
      setPaymentRequired(false);
      toast.success('Enrolled! You can start the course now.');
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        setError('Paid course checkout is completed on the web/desktop portal.');
      } else {
        setError(err instanceof ApiError ? err.message : 'Unable to enrol.');
      }
    } finally {
      setBusy(false);
    }
  };

  const openPreviewClip = async () => {
    if (!course?.previewAssetId) return;
    setPreviewLoading(true);
    setError(null);
    try {
      const pb = await mediaApi.playback(course.previewAssetId);
      if (pb.kind === 'progressive') {
        setPreviewUri(pb.url);
      } else if (Platform.OS === 'ios') {
        setPreviewUri(pb.hlsUrl);
      } else {
        const signed = await mediaApi.signedUrl(course.previewAssetId);
        setPreviewUri(signed.url);
      }
    } catch {
      setPreviewUri(publicFileUrl(course.previewAssetId));
    } finally {
      setPreviewLoading(false);
    }
  };

  const saveReview = async () => {
    if (!course) return;
    setSavingReview(true);
    setError(null);
    try {
      await catalogueApi.saveReview(course.slug, {
        rating: ratingInput,
        comment: commentInput.trim() ? commentInput.trim() : null,
      });
      const updated = await catalogueApi.reviews(course.slug);
      setReviews(updated);
      toast.success('Your review has been saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save review.');
    } finally {
      setSavingReview(false);
    }
  };

  const removeReview = async () => {
    if (!course) return;
    setSavingReview(true);
    setError(null);
    try {
      await catalogueApi.deleteReview(course.slug);
      setRatingInput(5);
      setCommentInput('');
      setReviews(await catalogueApi.reviews(course.slug));
      toast.success('Your review was deleted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete review.');
    } finally {
      setSavingReview(false);
    }
  };

  const myExistingReview = useMemo(
    () => reviews?.items.find((r) => r.mine) ?? null,
    [reviews],
  );

  if (loading || !course) return <LoadingView label="Loading course details…" />;

  const hasDiscount =
    !course.price.isFree &&
    course.price.discountPricePaise !== null &&
    course.price.discountPricePaise < course.price.pricePaise;

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      {error ? <Banner message={error} /> : null}

      {/* Breadcrumb + wishlist action */}
      <View style={styles.rowBetween}>
        <View style={styles.badges}>
          {course.category ? <Badge label={course.category.name} tone="primary" /> : null}
          <Badge label={course.level} />
          <Badge label={course.language.toUpperCase()} />
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          onPress={toggleWishlist}
          style={[styles.wishBtn, { borderColor: palette.border, backgroundColor: palette.card }]}
        >
          <Heart
            size={18}
            color={wishlisted ? palette.destructive : palette.mutedForeground}
            fill={wishlisted ? palette.destructive : 'transparent'}
          />
        </TouchableOpacity>
      </View>

      {/* Branded CourseThumbnail + Preview Clip trigger */}
      <View style={styles.thumbWrap}>
        <CourseThumbnail
          slug={course.slug}
          title={course.title}
          thumbnailAssetId={course.thumbnailAssetId}
          categoryName={course.category?.name}
        />
        {course.previewAssetId ? (
          <TouchableOpacity
            disabled={previewLoading}
            onPress={() => void openPreviewClip()}
            style={[styles.previewPill, { backgroundColor: palette.secondary }]}
          >
            <Play size={13} color={palette.secondaryForeground} />
            <Text style={{ color: palette.secondaryForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              {previewLoading ? 'Loading preview…' : 'Watch preview'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <Text style={[styles.title, { color: palette.foreground }]}>{course.title}</Text>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 20 }}>
        {course.shortDescription}
      </Text>

      {/* Rating, Students & Instructor link matching desktop course hero */}
      <View style={styles.heroStats}>
        {course.rating.average !== null ? (
          <View style={styles.inlineIcon}>
            <Star size={14} color={palette.rating} fill={palette.rating} />
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>
              {course.rating.average.toFixed(1)}
            </Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              ({course.rating.count} reviews)
            </Text>
          </View>
        ) : null}
        <View style={styles.inlineIcon}>
          <Users size={14} color={palette.mutedForeground} />
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
            {course.studentCount} {course.studentCount === 1 ? 'learner' : 'learners'}
          </Text>
        </View>
        <View style={styles.inlineIcon}>
          <Clock size={14} color={palette.mutedForeground} />
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
            {formatDurationShort(course.totalDurationSec)}
          </Text>
        </View>
      </View>

      {course.instructor ? (
        <TouchableOpacity
          onPress={() =>
            navigation.navigate('InstructorDetail', {
              id: course.instructor!.id,
              name: course.instructor!.displayName,
            })
          }
        >
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Taught by{' '}
            <Text style={{ color: palette.primary, fontFamily: 'Inter_600SemiBold' }}>
              {course.instructor.displayName} →
            </Text>
          </Text>
        </TouchableOpacity>
      ) : null}

      {/* Enrollment & Includes card matching desktop sticky aside */}
      <Card>
        <View style={styles.priceRow}>
          <Text style={[styles.priceBig, { color: course.price.isFree ? palette.success : palette.foreground }]}>
            {formatPriceLabel(course.price)}
          </Text>
          {hasDiscount ? (
            <Text style={[styles.priceStrike, { color: palette.mutedForeground }]}>
              {formatInr(course.price.pricePaise)}
            </Text>
          ) : null}
          {!course.price.isFree && effectivePricePaise(course.price) > 0 && hasDiscount ? (
            <Badge label="Discounted" tone="accent" />
          ) : null}
        </View>

        {enrolled && !paymentRequired ? (
          <AppButton
            title="Start / Continue course"
            icon={<Play size={16} color={palette.primaryForeground} />}
            onPress={() => navigation.navigate('CourseOutline', { slug: course.slug, title: course.title })}
          />
        ) : course.entranceTest && !entrancePassed ? (
          <AppButton
            title={`Take entrance test (${course.entranceTest.questionCount} Qs)`}
            onPress={() => navigation.navigate('EntranceTest', { slug: course.slug, title: course.title })}
          />
        ) : course.price.isFree ? (
          <AppButton title="Enrol for free" onPress={handleEnroll} loading={busy} />
        ) : (
          <Banner
            tone="primary"
            message={`Paid course (${formatPriceLabel(course.price)}). Complete Razorpay checkout on the web or desktop portal — access unlocks here automatically.`}
          />
        )}

        <AppButton
          title="Preview free lessons"
          variant="outline"
          onPress={() => navigation.navigate('CourseOutline', { slug: course.slug, title: course.title })}
        />

        <View style={[styles.includesBox, { borderTopColor: palette.border }]}>
          <Text style={[styles.includesHeading, { color: palette.foreground }]}>This course includes</Text>
          <View style={styles.bulletRow}>
            <BookOpen size={14} color={palette.primary} />
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
              {course.lessonCount} lessons · {formatDurationShort(course.totalDurationSec)} total
            </Text>
          </View>
          <View style={styles.bulletRow}>
            <Globe size={14} color={palette.primary} />
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
              Protected mobile playback (DRM & capture shield)
            </Text>
          </View>
          {course.certificateEnabled ? (
            <View style={styles.bulletRow}>
              <Award size={14} color={palette.primary} />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                Verified completion certificate
              </Text>
            </View>
          ) : null}
        </View>
      </Card>

      {/* Open live webinars */}
      {openClasses.length > 0 ? (
        <Card tone="wash">
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Open live webinars</Text>
          {openClasses.map((cls) => (
            <View key={cls.id} style={styles.liveRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>{cls.title}</Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{formatDateTime(cls.startsAt)}</Text>
              </View>
              <AppButton
                title="Register"
                variant="plum"
                icon={<Radio size={14} color={palette.secondaryForeground} />}
                onPress={() =>
                  navigation.navigate('LiveRegistration', { liveClassId: cls.id, title: cls.title })
                }
              />
            </View>
          ))}
        </Card>
      ) : null}

      {/* Segmented tabs matching desktop Overview / Curriculum / Instructor / Reviews */}
      <View style={[styles.tabsBar, { backgroundColor: palette.muted, borderColor: palette.border }]}>
        {(
          [
            ['overview', 'Overview'],
            ['curriculum', 'Curriculum'],
            ['instructor', 'Instructor'],
            ['reviews', `Reviews (${reviews?.count ?? 0})`],
          ] as [DetailTab, string][]
        ).map(([key, label]) => {
          const active = tab === key;
          return (
            <TouchableOpacity
              key={key}
              onPress={() => setTab(key)}
              style={[
                styles.tabBtn,
                active && { backgroundColor: palette.card },
              ]}
            >
              <Text
                style={{
                  color: active ? palette.primary : palette.mutedForeground,
                  fontSize: 12,
                  fontFamily: 'Inter_600SemiBold',
                }}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {tab === 'overview' ? (
        <>
          {course.learnings.length > 0 ? (
            <Card>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>What you will learn</Text>
              {course.learnings.map((item, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <CheckCircle2 size={15} color={palette.success} />
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1, lineHeight: 19 }}>{item}</Text>
                </View>
              ))}
            </Card>
          ) : null}

          {course.requirements.length > 0 ? (
            <Card>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Requirements</Text>
              {course.requirements.map((item, idx) => (
                <View key={idx} style={styles.bulletRow}>
                  <Text style={{ color: palette.primary, fontFamily: 'Inter_600SemiBold' }}>•</Text>
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1, lineHeight: 19 }}>{item}</Text>
                </View>
              ))}
            </Card>
          ) : null}

          {course.description ? (
            <Card>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Course description</Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 }}>
                {course.description}
              </Text>
            </Card>
          ) : null}

          {course.tags.length > 0 ? (
            <Card>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Topics & tags</Text>
              <View style={styles.tagsWrap}>
                {course.tags.map((tag) => (
                  <TouchableOpacity
                    key={tag}
                    onPress={() =>
                      navigation.navigate('MainTabs', { screen: 'CoursesTab', params: { q: tag } })
                    }
                    style={[styles.tagChip, { backgroundColor: palette.muted, borderColor: palette.border }]}
                  >
                    <Text style={{ color: palette.primary, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>#{tag}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </Card>
          ) : null}
        </>
      ) : null}

      {tab === 'curriculum' ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Curriculum</Text>
          {course.chapters.map((ch) => (
            <View key={ch.id} style={styles.chapterBlock}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 14 }}>
                {ch.position + 1}. {ch.title}
              </Text>
              {ch.lessons.map((l) => {
                const canOpen = l.isPreview || (enrolled && !paymentRequired);
                return (
                  <TouchableOpacity
                    key={l.id}
                    disabled={!canOpen}
                    onPress={() =>
                      navigation.navigate('LessonPlayer', {
                        lessonId: l.id,
                        courseSlug: course.slug,
                        courseTitle: course.title,
                      })
                    }
                    style={styles.lessonRow}
                  >
                    {canOpen ? (
                      <Play size={13} color={palette.primary} />
                    ) : (
                      <Lock size={13} color={palette.mutedForeground} />
                    )}
                    <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>{l.title}</Text>
                    {l.durationSec ? (
                      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                        {formatDurationShort(l.durationSec)}
                      </Text>
                    ) : null}
                    <Badge label={l.isPreview ? 'Preview' : l.kind} tone={l.isPreview ? 'primary' : 'neutral'} />
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </Card>
      ) : null}

      {tab === 'instructor' ? (
        <Card>
          {course.instructor ? (
            <>
              <View style={styles.instructorHeader}>
                <View style={[styles.instructorAvatar, { backgroundColor: palette.primaryLight }]}>
                  <UserCheck size={22} color={palette.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.foreground, fontSize: 17, fontFamily: 'Inter_600SemiBold' }}>
                    {course.instructor.displayName}
                  </Text>
                  {course.instructor.headline ? (
                    <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                      {course.instructor.headline}
                    </Text>
                  ) : null}
                </View>
              </View>
              <AppButton
                title="View faculty profile & courses"
                variant="plum"
                onPress={() =>
                  navigation.navigate('InstructorDetail', {
                    id: course.instructor!.id,
                    name: course.instructor!.displayName,
                  })
                }
              />
            </>
          ) : (
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
              Faculty details are published by the academic team.
            </Text>
          )}
        </Card>
      ) : null}

      {tab === 'reviews' ? (
        <>
          <Card>
            <View style={styles.rowBetween}>
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Learner ratings</Text>
              {reviews?.average !== null && reviews?.average !== undefined ? (
                <View style={styles.inlineIcon}>
                  <Star size={16} color={palette.rating} fill={palette.rating} />
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 16 }}>
                    {reviews.average.toFixed(1)}
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                    ({reviews.count})
                  </Text>
                </View>
              ) : null}
            </View>

            {reviews && reviews.count > 0 ? (
              <View style={styles.distList}>
                {[5, 4, 3, 2, 1].map((stars) => {
                  const count = reviews.distribution[stars - 1] ?? 0;
                  const pct = Math.round((count / reviews.count) * 100);
                  return (
                    <View key={stars} style={styles.distRow}>
                      <Text style={{ color: palette.foreground, fontSize: 12, width: 32, fontFamily: 'Inter_600SemiBold' }}>
                        {stars} ★
                      </Text>
                      <View style={[styles.distTrack, { backgroundColor: palette.chartTrack }]}>
                        <View
                          style={[
                            styles.distFill,
                            { backgroundColor: palette.rating, width: `${pct}%` },
                          ]}
                        />
                      </View>
                      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, width: 32, textAlign: 'right' }}>
                        {count}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
                No learner reviews yet.
              </Text>
            )}
          </Card>

          {enrolled ? (
            <Card tone="wash">
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
                {myExistingReview ? 'Update your review' : 'Write a review'}
              </Text>
              <View style={styles.starPickerRow}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <TouchableOpacity key={n} onPress={() => setRatingInput(n)} hitSlop={6}>
                    <Star
                      size={26}
                      color={n <= ratingInput ? palette.rating : palette.border}
                      fill={n <= ratingInput ? palette.rating : 'transparent'}
                    />
                  </TouchableOpacity>
                ))}
              </View>
              <AppInput
                label="Comment (optional)"
                value={commentInput}
                onChangeText={setCommentInput}
                placeholder="Share what helped you most in clinical practice…"
                multiline
              />
              <View style={styles.reviewActions}>
                <AppButton
                  title={myExistingReview ? 'Save review' : 'Submit review'}
                  onPress={saveReview}
                  loading={savingReview}
                  style={{ flex: 1 }}
                />
                {myExistingReview ? (
                  <AppButton
                    title="Delete"
                    variant="destructive"
                    icon={<Trash2 size={15} color={palette.destructiveForeground} />}
                    onPress={removeReview}
                    loading={savingReview}
                  />
                ) : null}
              </View>
            </Card>
          ) : null}

          {reviews && reviews.items.length > 0 ? (
            <Card>
              {reviews.items.map((r, i) => (
                <View
                  key={i}
                  style={[
                    styles.reviewBox,
                    i === 0 ? { borderTopWidth: 0, paddingTop: 0 } : { borderTopColor: palette.border },
                  ]}
                >
                  <View style={styles.rowBetween}>
                    <View style={styles.inlineIcon}>
                      <Text style={{ color: palette.foreground, fontFamily: 'Inter_600SemiBold', fontSize: 13 }}>
                        {r.authorName}
                      </Text>
                      {r.mine ? <Badge label="You" tone="primary" /> : null}
                    </View>
                    <Text style={{ color: palette.rating, fontFamily: 'Inter_600SemiBold', fontSize: 12 }}>
                      {'★'.repeat(r.rating)}
                    </Text>
                  </View>
                  {r.comment ? (
                    <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
                      {r.comment}
                    </Text>
                  ) : null}
                  {r.reply ? (
                    <View style={[styles.replyBox, { backgroundColor: palette.muted, borderColor: palette.border }]}>
                      <View style={styles.inlineIcon}>
                        <MessageSquare size={12} color={palette.primary} />
                        <Text style={{ color: palette.primary, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                          Instructor reply
                        </Text>
                      </View>
                      <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
                        {r.reply}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ))}
            </Card>
          ) : null}
        </>
      ) : null}

      <Modal
        visible={previewUri !== null}
        animationType="slide"
        onRequestClose={() => {
          if (previewFullscreen) {
            setPreviewFullscreen(false);
          } else {
            setPreviewUri(null);
          }
        }}
      >
        {previewUri ? (
          <PreviewVideoModal
            uri={previewUri}
            title={course.title}
            isFullscreen={previewFullscreen}
            onFullscreenChange={setPreviewFullscreen}
            onClose={() => {
              setPreviewFullscreen(false);
              setPreviewUri(null);
            }}
          />
        ) : null}
      </Modal>
    </Screen>
  );
}

function PreviewVideoModal({
  uri,
  title,
  isFullscreen,
  onFullscreenChange,
  onClose,
}: {
  uri: string;
  title: string;
  isFullscreen: boolean;
  onFullscreenChange: (fullscreen: boolean) => void;
  onClose: () => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const player = useVideoPlayer({ uri, useCaching: false }, (p) => {
    p.play();
  });

  const handleShielded = useCallback(() => {
    player.pause();
  }, [player]);

  return (
    <View
      style={[
        styles.modalRoot,
        {
          backgroundColor: '#000000',
          paddingTop: isFullscreen ? 0 : insets.top,
          paddingBottom: isFullscreen ? 0 : insets.bottom,
        },
      ]}
    >
      {isFullscreen ? <StatusBar hidden animated /> : null}
      {!isFullscreen ? (
        <View style={styles.modalHeader}>
          <Text style={styles.modalTitle} numberOfLines={1}>
            Preview · {title}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn}>
            <X size={20} color="#ffffff" />
          </TouchableOpacity>
        </View>
      ) : null}
      <ProtectedVideoStage
        player={player}
        onShielded={handleShielded}
        localFullscreenMode
        isFullscreen={isFullscreen}
        onFullscreenChange={onFullscreenChange}
        style={isFullscreen ? undefined : styles.modalVideo}
      />
      {!isFullscreen ? (
        <View style={{ padding: 16 }}>
          <AppButton
            title="Close preview"
            variant="secondary"
            onPress={onClose}
            style={{ backgroundColor: palette.card }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flex: 1, minWidth: 0 },
  wishBtn: { width: 42, height: 42, borderRadius: radii.md, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  thumbWrap: { position: 'relative' },
  previewPill: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  title: { ...typography.pageTitle },
  heroStats: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 14 },
  inlineIcon: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 10 },
  priceBig: { fontFamily: fonts.bold, fontSize: 21, letterSpacing: -0.3 },
  priceStrike: { fontFamily: fonts.regular, fontSize: 15, textDecorationLine: 'line-through' },
  includesBox: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, marginTop: 4, gap: 6 },
  includesHeading: { ...typography.label, fontFamily: fonts.semibold },
  sectionTitle: { ...typography.heading },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  liveRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 },
  tabsBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    padding: 4,
    borderRadius: radii.md,
    borderWidth: 1,
  },
  tabBtn: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: radii.sm,
  },
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagChip: { borderWidth: 1, borderRadius: radii.sm, paddingHorizontal: 10, paddingVertical: 5 },
  chapterBlock: { gap: 8, marginTop: 4 },
  lessonRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, paddingLeft: 4 },
  instructorHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  instructorAvatar: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  distList: { gap: 6 },
  distRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  distTrack: { flex: 1, height: 6, borderRadius: radii.sm, overflow: 'hidden' },
  distFill: { height: '100%', borderRadius: radii.sm },
  starPickerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  reviewBox: { borderTopWidth: 1, paddingTop: 10, gap: 6 },
  replyBox: { borderWidth: 1, borderRadius: radii.md, padding: 10, gap: 4, marginTop: 2 },
  modalRoot: { flex: 1, justifyContent: 'center' },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  modalTitle: { color: '#ffffff', fontFamily: fonts.semibold, fontSize: 15, flex: 1, paddingRight: 10 },
  modalCloseBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  modalVideo: { width: '100%', aspectRatio: 16 / 9 },
});
