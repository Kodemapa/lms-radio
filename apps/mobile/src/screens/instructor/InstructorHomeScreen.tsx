import { type DayCount, type InstructorDashboard } from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Activity,
  BookOpen,
  Check,
  CheckSquare,
  ChevronRight,
  Layers,
  MessageSquare,
  Plus,
  Radio,
  Users,
  X,
} from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { instructorApi } from '../../api/instructor-endpoints';
import {
  AppButton,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorHome'>;

export function InstructorHomeScreen({ navigation }: Props) {
  const palette = usePalette();
  const [data, setData] = useState<InstructorDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyInvId, setBusyInvId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      setData(await instructorApi.dashboard());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load instructor studio.');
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

  const respondInvite = async (id: string, accept: boolean) => {
    setBusyInvId(id);
    setError(null);
    try {
      if (accept) await instructorApi.acceptInvitation(id);
      else await instructorApi.declineInvitation(id);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to respond to invitation.');
    } finally {
      setBusyInvId(null);
    }
  };

  if (loading && !data) return <LoadingView label="Loading instructor studio…" />;

  const tools: Array<{
    title: string;
    subtitle: string;
    badge?: number;
    icon: React.ReactNode;
    onPress: () => void;
  }> = [
    {
      title: 'Courses & Create Course',
      subtitle: 'Create courses, edit chapters, quizzes, pricing & publish',
      badge: data?.drafts,
      icon: <Layers size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorCourses'),
    },
    {
      title: 'Submissions to Grade',
      subtitle: 'Review learner PDF & image assignments',
      badge: data?.pendingSubmissions,
      icon: <CheckSquare size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorSubmissions'),
    },
    {
      title: 'Learner Reviews',
      subtitle: 'Reply to course feedback or report issues',
      icon: <MessageSquare size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorReviews'),
    },
    {
      title: 'Live Classes & Webinars',
      subtitle: 'Schedule Zoom sessions, start/end, attendance & live quizzes',
      icon: <Radio size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorLiveClasses'),
    },
  ];

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} /> : null}

      {data && data.invitations.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
            Co-instructor invitations ({data.invitations.length})
          </Text>
          {data.invitations.map((inv) => (
            <Card key={inv.id} tone="wash">
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                  {inv.course.title}
                </Text>
                <Badge label={inv.role} tone="primary" />
              </View>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Invited by {inv.invitedBy} · {formatDateTime(inv.createdAt)}
              </Text>
              <View style={styles.actionsRow}>
                <AppButton
                  title="Accept"
                  icon={<Check size={14} color={palette.primaryForeground} />}
                  loading={busyInvId === inv.id}
                  onPress={() => void respondInvite(inv.id, true)}
                  style={{ flex: 1 }}
                />
                <AppButton
                  title="Decline"
                  variant="outline"
                  icon={<X size={14} color={palette.primary} />}
                  loading={busyInvId === inv.id}
                  onPress={() => void respondInvite(inv.id, false)}
                />
              </View>
            </Card>
          ))}
        </View>
      ) : null}

      {data ? (
        <>
          <View style={styles.kpiGrid}>
            <KpiCard
              label="Courses"
              value={data.totalCourses}
              sub={`${data.published} published · ${data.inReview} review · ${data.drafts} draft`}
              icon={<BookOpen size={15} color={palette.primary} />}
            />
            <KpiCard
              label="Students"
              value={data.totalStudents}
              sub={`${data.activeLearners} active (7d)`}
              icon={<Users size={15} color={palette.primary} />}
            />
            <KpiCard
              label="Pending grading"
              value={data.pendingSubmissions}
              sub={`${data.totalLessons} total lessons`}
              icon={<CheckSquare size={15} color={palette.accentDeep} />}
            />
            <KpiCard
              label="Completions (30d)"
              value={data.completions30d}
              sub="Lesson completions"
              icon={<Activity size={15} color={palette.primary} />}
            />
          </View>

          <Card tone="wash">
            <EnrolmentMiniChart data={data.enrolmentsByDay} color={palette.primary} />
          </Card>
        </>
      ) : null}

      <View style={styles.rowBetween}>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Instructor studio</Text>
        <AppButton
          title="New course"
          variant="plum"
          icon={<Plus size={14} color={palette.secondaryForeground} />}
          onPress={() => navigation.navigate('InstructorCourses')}
        />
      </View>

      <View style={{ gap: 10 }}>
        {tools.map((t) => (
          <TouchableOpacity key={t.title} activeOpacity={0.85} onPress={t.onPress}>
            <Card>
              <View style={styles.toolRow}>
                <View style={[styles.toolIcon, { backgroundColor: palette.primaryLight }]}>{t.icon}</View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>{t.title}</Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{t.subtitle}</Text>
                </View>
                {typeof t.badge === 'number' && t.badge > 0 ? (
                  <Badge label={String(t.badge)} tone="accent" />
                ) : null}
                <ChevronRight size={17} color={palette.mutedForeground} />
              </View>
            </Card>
          </TouchableOpacity>
        ))}
      </View>

      {data && data.recentCourses.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Recent courses</Text>
          {data.recentCourses.map((c) => (
            <TouchableOpacity
              key={c.id}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('InstructorCourseEditor', { courseId: c.id, title: c.title })}
            >
              <Card>
                <View style={styles.rowBetween}>
                  <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                    {c.title}
                  </Text>
                  <Badge
                    label={c.status}
                    tone={
                      c.status === 'PUBLISHED'
                        ? 'success'
                        : c.status === 'IN_REVIEW'
                          ? 'primary'
                          : 'neutral'
                    }
                  />
                </View>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  Role: {c.myRole} · {c.lessonCount} lessons · {c.studentCount} students
                </Text>
                {c.changesRequested ? (
                  <Banner
                    tone="destructive"
                    message={`Changes requested: ${c.changesRequested.note ?? 'Check review notes'}`}
                  />
                ) : null}
              </Card>
            </TouchableOpacity>
          ))}
        </View>
      ) : data ? (
        <EmptyState
          title="No courses created yet"
          subtitle="Tap New course above to create your first fetal medicine course."
        />
      ) : null}
    </Screen>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: number;
  sub: string;
  icon: React.ReactNode;
}) {
  const palette = usePalette();
  return (
    <Card style={styles.kpiCard}>
      <View style={styles.kpiHeader}>
        {icon}
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{label}</Text>
      </View>
      <Text style={[styles.kpiValue, { color: palette.foreground }]}>{value}</Text>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }} numberOfLines={2}>
        {sub}
      </Text>
    </Card>
  );
}

function EnrolmentMiniChart({ data, color }: { data: DayCount[]; color: string }) {
  const palette = usePalette();
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const max = Math.max(1, ...data.map((d) => d.count));
  const width = 280;
  const height = 44;
  const barW = width / Math.max(1, data.length);

  return (
    <View style={{ gap: 6 }}>
      <View style={styles.rowBetween}>
        <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
          Enrolments (last 30 days)
        </Text>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{total} total</Text>
      </View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        {data.map((d, idx) => {
          const h = d.count === 0 ? 2 : Math.max(4, Math.round((d.count / max) * (height - 4)));
          return (
            <Rect
              key={d.date}
              x={idx * barW + 1}
              y={height - h}
              width={Math.max(2, barW - 2)}
              height={h}
              rx={1.5}
              fill={d.count === 0 ? palette.border : color}
            />
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  actionsRow: { flexDirection: 'row', gap: 8 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: { flexBasis: '48%', flexGrow: 1, minWidth: 140, gap: 4 },
  kpiHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kpiValue: { fontSize: 24, fontFamily: 'Inter_700Bold' },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toolIcon: { width: 38, height: 38, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center' },
});
