import {
  formatCountdown,
  secondsLeft,
  type LiveClassSummary,
  type MyCourse,
  type MyExam,
  type MyExams,
} from '@obgyn/types';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Award,
  Bell,
  BookOpen,
  Clock,
  GraduationCap,
  Layers,
  Monitor,
  Moon,
  Play,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { learningApi, liveApi, notificationsApi, userApi } from '../../api/endpoints';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import {
  AppButton,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  ProgressBar,
  Screen,
} from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { type ThemePreference, useThemePreference } from '../../context/ThemeContext';
import { type AppStackParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { fonts, radii, typography, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Nav = NativeStackNavigationProp<AppStackParamList>;

const EXAM_STATE_RANK: Record<MyExam['state'], number> = {
  IN_PROGRESS: 0,
  LIVE: 1,
  UPCOMING: 2,
  FINISHED: 3,
  MISSED: 4,
};

function nextTheme(current: ThemePreference): ThemePreference {
  if (current === 'system') return 'light';
  if (current === 'light') return 'dark';
  return 'system';
}

export function DashboardScreen() {
  const palette = usePalette();
  const { scaleFont } = useResponsive();
  const { preference, setPreference } = useThemePreference();
  const navigation = useNavigation<Nav>();
  const { user } = useAuth();
  const [courses, setCourses] = useState<MyCourse[]>([]);
  const [liveClasses, setLiveClasses] = useState<LiveClassSummary[]>([]);
  const [examsData, setExamsData] = useState<MyExams | null>(null);
  const [unread, setUnread] = useState(0);
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const [learning, live, count, exams] = await Promise.all([
        userApi.myLearning(),
        liveApi.mine().catch(() => ({ items: [] })),
        notificationsApi.unreadCount().catch(() => 0),
        learningApi.myExams().catch(() => null),
      ]);
      setCourses(learning);
      setLiveClasses(
        live.items.filter((c) => c.status === 'LIVE' || c.status === 'SCHEDULED').slice(0, 3),
      );
      setUnread(count);
      setExamsData(exams);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load]),
  );

  const sortedExams = useMemo(() => {
    if (!examsData?.exams.length) return [];
    return [...examsData.exams].sort((a, b) => EXAM_STATE_RANK[a.state] - EXAM_STATE_RANK[b.state]);
  }, [examsData]);

  const hasActiveCountdown = useMemo(
    () => sortedExams.some((e) => e.state === 'IN_PROGRESS' || e.state === 'UPCOMING'),
    [sortedExams],
  );

  useEffect(() => {
    if (!hasActiveCountdown) return;
    const id = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [hasActiveCountdown]);

  const offsetMs = useMemo(() => {
    if (!examsData?.serverNow) return 0;
    return new Date(examsData.serverNow).getTime() - Date.now();
  }, [examsData?.serverNow]);

  if (loading) return <LoadingView label="Loading your learning…" />;

  const ThemeIcon = preference === 'light' ? Sun : preference === 'dark' ? Moon : Monitor;

  return (
    <Screen edges={['top', 'left', 'right']} refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.greeting, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(21) }]}>
            Welcome, {user?.displayName ?? 'Learner'}
          </Text>
          <Text style={{ color: palette.mutedForeground, ...typography.bodyMuted, marginTop: 2 }}>
            Continue your fetal medicine & ultrasound training
          </Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Theme: ${preference}. Tap to switch`}
            onPress={() => setPreference(nextTheme(preference))}
            style={[styles.iconBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
          >
            <ThemeIcon size={18} color={palette.foreground} />
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            onPress={() => navigation.navigate('Notifications')}
            style={[styles.iconBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
          >
            <Bell size={19} color={palette.foreground} />
            {unread > 0 ? (
              <View style={[styles.bellBadge, { backgroundColor: palette.accentDeep }]}>
                <Text style={styles.bellBadgeText}>{unread > 99 ? '99+' : unread}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>
      </View>

      {/* Quick discovery shortcuts matching desktop site header links */}
      <View style={styles.quickNavRow}>
        <QuickPill
          label="Catalogue"
          icon={<BookOpen size={14} color={palette.primary} />}
          onPress={() => navigation.navigate('MainTabs', { screen: 'CoursesTab' })}
        />
        <QuickPill
          label="Instructors"
          icon={<Users size={14} color={palette.primary} />}
          onPress={() => navigation.navigate('Instructors')}
        />
        <QuickPill
          label="Live classes"
          icon={<Radio size={14} color={palette.primary} />}
          onPress={() => navigation.navigate('MainTabs', { screen: 'LiveTab' })}
        />
        <QuickPill
          label="Teach with us"
          icon={<GraduationCap size={14} color={palette.primary} />}
          onPress={() => navigation.navigate('BecomeInstructor')}
        />
        {(user?.role === 'FACULTY' || user?.role === 'ADMIN') ? (
          <>
            <QuickPill
              label="Instructor Studio"
              icon={<Layers size={14} color={palette.primary} />}
              onPress={() => navigation.navigate('InstructorHome')}
            />
            <QuickPill
              label="Create Course"
              icon={<BookOpen size={14} color={palette.primary} />}
              onPress={() => navigation.navigate('InstructorCourses')}
            />
          </>
        ) : null}
        {user?.role === 'ADMIN' ? (
          <>
            <QuickPill
              label="Admin Console"
              icon={<ShieldCheck size={14} color={palette.accentDeep} />}
              onPress={() => navigation.navigate('AdminHome')}
            />
            <QuickPill
              label="Add Instructor"
              icon={<UserPlus size={14} color={palette.accentDeep} />}
              onPress={() => navigation.navigate('AdminUsers')}
            />
          </>
        ) : null}
      </View>

      {error ? <Banner message={error} /> : null}

      {/* Proctored Exams panel matching web learning/page.tsx + ExamsDashboard */}
      {sortedExams.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Exams</Text>
          {sortedExams.map((exam) => (
            <ExamStatusCard
              key={exam.lessonId}
              exam={exam}
              offsetMs={offsetMs}
              tick={tick}
              onOpenCourse={() =>
                navigation.navigate('CourseOutline', {
                  slug: exam.course.slug,
                  title: exam.course.title,
                })
              }
            />
          ))}
        </View>
      ) : null}

      {liveClasses.length > 0 ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Live & upcoming classes</Text>
          {liveClasses.map((cls) => (
            <Card key={cls.id}>
              <View style={styles.rowBetween}>
                <Badge
                  label={cls.status === 'LIVE' ? 'LIVE NOW' : 'SCHEDULED'}
                  tone={cls.status === 'LIVE' ? 'destructive' : 'primary'}
                />
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {formatDateTime(cls.startsAt)}
                </Text>
              </View>
              <Text style={[styles.cardTitle, { color: palette.foreground }]}>{cls.title}</Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{cls.courseTitle}</Text>
              <AppButton
                title={cls.status === 'LIVE' ? 'Join classroom' : 'Open classroom'}
                icon={<Radio size={16} color={palette.primaryForeground} />}
                onPress={() =>
                  navigation.navigate('LiveClassroom', { liveClassId: cls.id, title: cls.title })
                }
              />
            </Card>
          ))}
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>My learning</Text>
        {courses.length === 0 ? (
          <EmptyState
            title="No enrolled courses yet"
            subtitle="Browse published courses and enrol to start learning."
            action={
              <AppButton
                title="Browse courses"
                icon={<BookOpen size={16} color={palette.primaryForeground} />}
                onPress={() => navigation.navigate('MainTabs', { screen: 'CoursesTab' })}
              />
            }
          />
        ) : (
          courses.map((item) => (
            <Card key={item.course.id}>
              <CourseThumbnail
                slug={item.course.slug}
                title={item.course.title}
                thumbnailAssetId={item.course.thumbnailAssetId}
                categoryName={item.course.category?.name}
                compact
              />
              <View style={styles.rowBetween}>
                <Badge label={`${item.progress.percent}% complete`} tone="primary" />
                {item.certificateSerial ? <Badge label="Certified" tone="success" /> : null}
              </View>
              <Text style={[styles.cardTitle, { color: palette.foreground }]}>
                {item.course.title}
              </Text>
              <ProgressBar percent={item.progress.percent} />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {item.progress.completed} of {item.progress.total} lessons completed
              </Text>
              {item.paymentRequired ? (
                <Banner message="This course is now paid. Complete purchase on the web/desktop portal to unlock." />
              ) : null}
              <View style={styles.actionsRow}>
                <AppButton
                  title={item.resumeLessonId ? 'Continue' : 'Start'}
                  icon={<Play size={15} color={palette.primaryForeground} />}
                  style={{ flex: 1, minWidth: 110 }}
                  disabled={item.paymentRequired}
                  onPress={() => {
                    if (item.resumeLessonId) {
                      navigation.navigate('LessonPlayer', {
                        lessonId: item.resumeLessonId,
                        courseSlug: item.course.slug,
                        courseTitle: item.course.title,
                      });
                    } else {
                      navigation.navigate('CourseOutline', {
                        slug: item.course.slug,
                        title: item.course.title,
                      });
                    }
                  }}
                />
                <AppButton
                  title="Progress"
                  variant="outline"
                  icon={<TrendingUp size={15} color={palette.primary} />}
                  onPress={() =>
                    navigation.navigate('CourseProgressReport', {
                      slug: item.course.slug,
                      title: item.course.title,
                    })
                  }
                />
                {item.certificateSerial ? (
                  <AppButton
                    title="Certificate"
                    variant="secondary"
                    icon={<Award size={15} color={palette.primary} />}
                    onPress={() =>
                      navigation.navigate('Certificate', { serial: item.certificateSerial! })
                    }
                  />
                ) : null}
              </View>
              <View style={styles.cardFooterLinks}>
                <TouchableOpacity
                  onPress={() =>
                    navigation.navigate('CourseOutline', {
                      slug: item.course.slug,
                      title: item.course.title,
                    })
                  }
                >
                  <Text style={{ color: palette.primary, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                    Chapters & lessons →
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => navigation.navigate('CourseDetail', { slug: item.course.slug })}
                >
                  <Text style={{ color: palette.mutedForeground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                    Course info
                  </Text>
                </TouchableOpacity>
              </View>
            </Card>
          ))
        )}
      </View>
    </Screen>
  );
}

function QuickPill({
  label,
  icon,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
}) {
  const palette = usePalette();
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPress}
      style={[
        styles.quickPill,
        { backgroundColor: palette.card, borderColor: palette.border },
      ]}
    >
      {icon}
      <Text style={[styles.quickPillText, { color: palette.foreground }]}>{label}</Text>
    </TouchableOpacity>
  );
}

function ExamStatusCard({
  exam,
  offsetMs,
  tick: _tick,
  onOpenCourse,
}: {
  exam: MyExam;
  offsetMs: number;
  tick: number;
  onOpenCourse: () => void;
}) {
  const palette = usePalette();
  const stateLabel =
    exam.state === 'IN_PROGRESS'
      ? 'IN PROGRESS'
      : exam.state === 'LIVE'
        ? 'LIVE NOW'
        : exam.state === 'UPCOMING'
          ? 'UPCOMING'
          : exam.state === 'FINISHED'
            ? 'FINISHED'
            : 'MISSED';
  const tone: 'primary' | 'destructive' | 'success' | 'accent' | 'neutral' =
    exam.state === 'IN_PROGRESS' || exam.state === 'LIVE'
      ? 'destructive'
      : exam.state === 'FINISHED'
        ? exam.passed
          ? 'success'
          : 'accent'
        : exam.state === 'UPCOMING'
          ? 'primary'
          : 'neutral';

  const countdownTarget =
    exam.state === 'IN_PROGRESS' ? exam.endsAt : exam.state === 'UPCOMING' ? exam.opensAt : null;
  const remaining = countdownTarget ? secondsLeft(countdownTarget, offsetMs) : null;

  return (
    <Card tone={exam.state === 'IN_PROGRESS' || exam.state === 'LIVE' ? 'wash' : 'default'}>
      <View style={styles.rowBetween}>
        <Badge label={stateLabel} tone={tone} />
        <View style={styles.inlineMeta}>
          <Clock size={12} color={palette.mutedForeground} />
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
            {exam.durationMin}m · {exam.questionCount} Qs
          </Text>
        </View>
      </View>

      <Text style={[styles.cardTitle, { color: palette.foreground }]}>{exam.title}</Text>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{exam.course.title}</Text>

      <View style={styles.examBadges}>
        {exam.proctored ? (
          <Badge
            label={
              exam.maxWarnings > 0
                ? `Webcam proctored · max ${exam.maxWarnings} warnings`
                : 'Webcam proctored'
            }
            tone="accent"
          />
        ) : null}
        {exam.aiMonitoring ? <Badge label="AI monitored" tone="primary" /> : null}
        {exam.state === 'FINISHED' && exam.scorePercent !== null ? (
          <Badge
            label={`${exam.scorePercent}% · ${exam.passed ? 'Passed' : 'Not passed'}`}
            tone={exam.passed ? 'success' : 'destructive'}
          />
        ) : null}
        {exam.review ? <Badge label={`Review: ${exam.review}`} tone="neutral" /> : null}
      </View>

      {remaining !== null && (exam.state === 'IN_PROGRESS' || exam.state === 'UPCOMING') ? (
        <Text style={{ color: palette.primary, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
          {exam.state === 'IN_PROGRESS' ? 'Time left: ' : 'Opens in '}
          {formatCountdown(remaining)}
        </Text>
      ) : null}

      {exam.opensAt && exam.state === 'UPCOMING' ? (
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          Window opens {formatDateTime(exam.opensAt)}
        </Text>
      ) : null}

      {(exam.state === 'LIVE' || exam.state === 'IN_PROGRESS') ? (
        <View style={[styles.proctorNote, { backgroundColor: palette.accentLight, borderColor: palette.border }]}>
          <ShieldAlert size={15} color={palette.accentDeep} />
          <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 12, flex: 1, lineHeight: 17 }}>
            Proctored sittings require desktop/web webcam monitoring. Open this course on desktop or web to sit the exam.
          </Text>
        </View>
      ) : null}

      <AppButton title="Open course syllabus" variant="outline" onPress={onOpenCourse} />
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingTop: 4, paddingRight: 2 },
  greeting: { ...typography.pageTitle },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBadgeText: { color: '#ffffff', fontFamily: fonts.bold, fontSize: 10 },
  quickNavRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  quickPillText: { fontFamily: fonts.medium, fontSize: 13 },
  section: { gap: 10 },
  sectionTitle: { ...typography.heading },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  inlineMeta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardTitle: { ...typography.subheading },
  examBadges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  proctorNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: 10,
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  cardFooterLinks: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
});
