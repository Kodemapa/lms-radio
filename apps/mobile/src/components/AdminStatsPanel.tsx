import { type AdminStats, type DayCount } from '@obgyn/types';
import { Award, BookOpen, ShieldCheck, Users } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { usePalette } from '../theme/tokens';
import { formatDateTime } from '../utils/format';
import { Card } from './ui';

/**
 * The admin KPI cards (2x2) and the 30-day activity charts, built from the
 * `GET /admin/stats` response. Shown on the Admin Console and on an admin's Home.
 */
export function AdminStatsPanel({ stats }: { stats: AdminStats }) {
  const palette = usePalette();
  return (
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
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>30-day activity</Text>
        <MiniBarChart
          label="Daily enrolments"
          data={stats.daily.enrolments}
          color={palette.primary}
        />
        <MiniBarChart label="Daily signups" data={stats.daily.signups} color={palette.accentDeep} />
        <Text
          style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}
        >
          Updated {formatDateTime(stats.generatedAt)}
        </Text>
      </Card>
    </>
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
        <Text
          style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}
        >
          {label}
        </Text>
      </View>
      <Text style={[styles.kpiValue, { color: palette.foreground }]}>{value}</Text>
      <Text
        style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}
        numberOfLines={2}
      >
        {sub}
      </Text>
    </Card>
  );
}

function MiniBarChart({ label, data, color }: { label: string; data: DayCount[]; color: string }) {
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
        <Text style={{ color: palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
          {label}
        </Text>
        <Text
          style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}
        >
          {total} total
        </Text>
      </View>
      <Svg
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
      >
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
});
