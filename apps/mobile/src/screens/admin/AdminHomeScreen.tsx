import { type AdminStats } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  Activity,
  CheckCircle2,
  ClipboardList,
  FileText,
  Film,
  FolderTree,
  GraduationCap,
  Inbox,
  MessageSquareWarning,
  UserPlus,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { adminApi } from '../../api/admin-endpoints';
import { AdminStatsPanel } from '../../components/AdminStatsPanel';
import { Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';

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
      title: 'Course Review',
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

      {stats ? <AdminStatsPanel stats={stats} /> : null}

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

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_700Bold' },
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
