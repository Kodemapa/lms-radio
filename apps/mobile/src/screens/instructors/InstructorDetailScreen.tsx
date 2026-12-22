import { type CourseSummary, type PublicInstructor } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { BookOpen, Users } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { catalogueApi, instructorsApi, userApi } from '../../api/endpoints';
import { CourseCard } from '../../components/CourseCard';
import { Badge, Banner, Card, EmptyState, LoadingView, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { type AppStackParamList } from '../../navigation/types';
import { usePalette } from '../../theme/tokens';
import { toast } from '../../components/Toast';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorDetail'>;

export function InstructorDetailScreen({ route, navigation }: Props) {
  const { id, name } = route.params;
  const palette = usePalette();
  const [instructor, setInstructor] = useState<PublicInstructor | null>(null);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [wishIds, setWishIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      if (name) navigation.setOptions({ title: name });
      const [inst, courseList, wish] = await Promise.all([
        instructorsApi.detail(id),
        catalogueApi.courses({ instructor: id, pageSize: 30 }),
        userApi.wishlistIds().catch(() => [] as string[]),
      ]);
      setInstructor(inst);
      setCourses(courseList.items);
      setWishIds(new Set(wish));
      navigation.setOptions({ title: inst.displayName });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load instructor profile.');
    } finally {
      setLoading(false);
    }
  }, [id, name, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleWishlist = async (courseId: string) => {
    const saved = wishIds.has(courseId);
    setWishIds((prev) => {
      const next = new Set(prev);
      if (saved) next.delete(courseId);
      else next.add(courseId);
      return next;
    });
    try {
      if (saved) await userApi.removeFromWishlist(courseId);
      else await userApi.addToWishlist(courseId);
      if (saved) toast.success('Removed from your wishlist.');
      else toast.success('Added to your wishlist.');
    } catch {
      toast.error('Something went wrong. Please try again.');
      setWishIds((prev) => {
        const next = new Set(prev);
        if (saved) next.add(courseId);
        else next.delete(courseId);
        return next;
      });
    }
  };

  if (loading) return <LoadingView label="Loading faculty profile…" />;

  const avatarUri = optionalFileUrl(instructor?.avatarAssetId);
  const initials = (instructor?.displayName ?? 'F')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  return (
    <Screen>
      {error ? <Banner message={error} /> : null}

      {instructor ? (
        <Card tone="wash">
          <View style={styles.header}>
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatarFallback, { backgroundColor: palette.primaryLight }]}>
                <Text style={[styles.initials, { color: palette.primary }]}>{initials}</Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
              <Text style={[styles.name, { color: palette.foreground }]}>{instructor.displayName}</Text>
              {instructor.headline ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{instructor.headline}</Text>
              ) : null}
              <View style={styles.badges}>
                <Badge
                  label={`${instructor.courseCount} ${instructor.courseCount === 1 ? 'course' : 'courses'}`}
                  tone="primary"
                />
                <Badge
                  label={`${instructor.studentCount} ${instructor.studentCount === 1 ? 'learner' : 'learners'}`}
                  tone="accent"
                />
              </View>
            </View>
          </View>

          {instructor.bio ? (
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14, lineHeight: 21 }}>
              {instructor.bio}
            </Text>
          ) : null}

          <View style={styles.statsRow}>
            <View style={styles.stat}>
              <BookOpen size={14} color={palette.primary} />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Published curriculum
              </Text>
            </View>
            <View style={styles.stat}>
              <Users size={14} color={palette.primary} />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                Verified faculty
              </Text>
            </View>
          </View>
        </Card>
      ) : null}

      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
        Courses by {instructor?.displayName ?? 'Instructor'}
      </Text>

      {courses.length === 0 ? (
        <EmptyState title="No published courses yet" />
      ) : (
        courses.map((course) => (
          <CourseCard
            key={course.id}
            course={course}
            wishlisted={wishIds.has(course.id)}
            onToggleWishlist={() => void toggleWishlist(course.id)}
            onPress={() => navigation.navigate('CourseDetail', { slug: course.slug })}
          />
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 64, height: 64, borderRadius: 32 },
  avatarFallback: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 22, fontFamily: 'Inter_700Bold' },
  name: { fontSize: 19, fontFamily: 'Inter_700Bold' },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_600SemiBold', marginTop: 4 },
});
