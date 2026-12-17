import { type PublicInstructor } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArrowUpRight, BookOpen, Users } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { instructorsApi } from '../../api/endpoints';
import { Banner, Card, EmptyState, LoadingView, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'Instructors'>;

export function InstructorsScreen({ navigation }: Props) {
  const palette = usePalette();
  const [items, setItems] = useState<PublicInstructor[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      setItems(await instructorsApi.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load instructors.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading) return <LoadingView label="Loading faculty…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <Text style={[styles.subtitle, { color: palette.mutedForeground }]}>
        Fetal medicine specialists and teaching faculty behind our courses.
      </Text>
      {error ? <Banner message={error} /> : null}
      {items.length === 0 ? (
        <EmptyState title="No instructors published yet" />
      ) : (
        items.map((inst) => {
          const avatarUri = optionalFileUrl(inst.avatarAssetId);
          const initials = inst.displayName
            .split(/\s+/)
            .slice(0, 2)
            .map((p) => p[0]?.toUpperCase() ?? '')
            .join('');
          return (
            <TouchableOpacity
              key={inst.id}
              activeOpacity={0.86}
              onPress={() =>
                navigation.navigate('InstructorDetail', { id: inst.id, name: inst.displayName })
              }
            >
              <Card>
                <View style={styles.row}>
                  {avatarUri ? (
                    <Image source={{ uri: avatarUri }} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatarFallback, { backgroundColor: palette.primaryLight }]}>
                      <Text style={[styles.initials, { color: palette.primary }]}>{initials}</Text>
                    </View>
                  )}
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text style={[styles.name, { color: palette.foreground }]} numberOfLines={1}>
                      {inst.displayName}
                    </Text>
                    {inst.headline ? (
                      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }} numberOfLines={2}>
                        {inst.headline}
                      </Text>
                    ) : null}
                  </View>
                  <View style={[styles.arrowCircle, { backgroundColor: palette.secondary }]}>
                    <ArrowUpRight size={15} color={palette.secondaryForeground} />
                  </View>
                </View>

                {inst.bio ? (
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }} numberOfLines={3}>
                    {inst.bio}
                  </Text>
                ) : null}

                <View style={styles.statsRow}>
                  <View style={styles.stat}>
                    <BookOpen size={13} color={palette.primary} />
                    <Text style={{ color: palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                      {inst.courseCount} {inst.courseCount === 1 ? 'course' : 'courses'}
                    </Text>
                  </View>
                  <View style={styles.stat}>
                    <Users size={13} color={palette.primary} />
                    <Text style={{ color: palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                      {inst.studentCount} {inst.studentCount === 1 ? 'learner' : 'learners'}
                    </Text>
                  </View>
                </View>
              </Card>
            </TouchableOpacity>
          );
        })
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  subtitle: { fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  avatarFallback: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  name: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  arrowCircle: { width: 30, height: 30, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center' },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 2 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});
