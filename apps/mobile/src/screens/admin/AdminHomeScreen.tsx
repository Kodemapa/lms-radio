import { type AdminStats, type DayCount } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Activity,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  FileText,
  Film,
  FolderTree,
  GraduationCap,
  Inbox,
  MessageSquareWarning,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { adminApi } from '../../api/admin-endpoints';
import { Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'AdminHome'>;

export function AdminHomeScreen({ navigation }: Props) {
  const palette = usePalette();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      setStats(await adminApi.stats());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin stats.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading && !stats) return <LoadingView label="Loading admin console…" />;

  const adminTools: Array<{
    title: string;
    subtitle: string;
    badge?: number;
    icon: React.ReactNode;
    onPress: () => void;
  }> = [
    {
      title: 'Users & Add Instructor',
      subtitle: 'Create faculty, search users, roles, block',
      icon: <UserPlus size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminUsers'),
    },
    {
      title: 'Instructor Applications',
      subtitle: 'Review pending & past faculty applications',
      badge: stats?.pending.applications,
      icon: <GraduationCap size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminApplications'),
    },
    {
      title: 'Course Review Queue',
      subtitle: 'Publish, request changes & history',
      badge: stats?.pending.courseReviews,
      icon: <CheckCircle2 size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminCourseReview'),
    },
    {
      title: 'Reported Reviews',
      subtitle: 'Hide, restore or dismiss review reports',
      badge: stats?.pending.reportedReviews,
      icon: <MessageSquareWarning size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminReviews'),
    },
    {
      title: 'Categories',
      subtitle: 'Topics, sub-categories & display order',
      icon: <FolderTree size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminCategories'),
    },
    {
      title: 'Application Form Fields',
      subtitle: 'Built-in & custom faculty questions',
      icon: <ClipboardList size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminApplicationFields'),
    },
    {
      title: 'Video DRM Packaging',
      subtitle: 'Encrypted stream queue & retries',
      badge: stats?.pending.failedVideos,
      icon: <Film size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminMedia'),
    },
    {
      title: 'Contact Inbox',
      subtitle: 'Learner enquiries & handled status',
      icon: <Inbox size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminMessages'),
    },
    {
      title: 'CMS, FAQs, Settings & Mail',
      subtitle: 'Pages, FAQs, UI text, SEO, SMTP test',
      icon: <FileText size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminContent'),
    },
    {
      title: 'Audit Log & CSV Exports',
      subtitle: 'Security logs & downloadable CSV reports',
      icon: <Activity size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('AdminAudit'),
    },
  ];

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} /> : null}

      {stats ? (
        <>
          <View style={styles.kpiGrid}>
            <KpiCard
              label="Learners"
              value={stats.users.learners}
              sub={`+${stats.users.newLast30Days} (30d)`}
              icon={<Users size={16} color={palette.primary} />}
            />
            <KpiCard
              label="Instructors"
              value={stats.users.instructors}
              sub={`${stats.users.admins} admin · ${stats.users.blocked} blocked`}
              icon={<ShieldCheck size={16} color={palette.primary} />}
            />
            <KpiCard
              label="Published courses"
              value={stats.courses.PUBLISHED ?? 0}
              sub={`${stats.courses.IN_REVIEW ?? 0} review · ${stats.courses.DRAFT ?? 0} draft`}
              icon={<BookOpen size={16} color={palette.primary} />}
            />
            <KpiCard
              label="Enrolments"
              value={stats.enrolments.total}
              sub={`${stats.certificates.total} certificates`}
              icon={<Award size={16} color={palette.primary} />}
            />
          </View>

          <Card tone="wash">
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
              30-day activity
            </Text>
            <MiniBarChart label="Daily enrolments" data={stats.daily.enrolments} color={palette.primary} />
            <MiniBarChart label="Daily signups" data={stats.daily.signups} color={palette.accentDeep} />
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              Updated {formatDateTime(stats.generatedAt)}
            </Text>
          </Card>
        </>
      ) : null}

      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Admin tools</Text>

      <View style={styles.toolsList}>
        {adminTools.map((tool) => (
          <TouchableOpacity key={tool.title} activeOpacity={0.85} onPress={tool.onPress}>
            <Card style={styles.toolCard}>
              <View style={styles.toolRow}>
                <View style={[styles.toolIcon, { backgroundColor: palette.primaryLight }]}>
                  {tool.icon}
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                    {tool.title}
                  </Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                    {tool.subtitle}
                  </Text>
                </View>
                {typeof tool.badge === 'number' && tool.badge > 0 ? (
                  <Badge label={String(tool.badge)} tone="accent" />
                ) : null}
              </View>
            </Card>
          </TouchableOpacity>
        ))}
      </View>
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
        <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
          {label}
        </Text>
      </View>
      <Text style={[styles.kpiValue, { color: palette.foreground }]}>{value}</Text>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }} numberOfLines={2}>
        {sub}
      </Text>
    </Card>
  );
}

function MiniBarChart({
  label,
  data,
  color,
}: {
  label: string;
  data: DayCount[];
  color: string;
}) {
  const palette = usePalette();
  const total = data.reduce((sum, d) => sum + d.count, 0);
  const max = Math.max(1, ...data.map((d) => d.count));
  const width = 280;
  const height = 42;
  const count = Math.max(1, data.length);
  const barW = width / count;

  return (
    <View style={{ gap: 4 }}>
      <View style={styles.chartHeader}>
        <Text style={{ color: palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{label}</Text>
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
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: { flexBasis: '48%', flexGrow: 1, minWidth: 140, gap: 4 },
  kpiHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kpiValue: { fontSize: 24, fontFamily: 'Inter_700Bold' },
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_700Bold' },
  chartHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  toolsList: { gap: 10 },
  toolCard: { paddingVertical: 12 },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toolIcon: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
