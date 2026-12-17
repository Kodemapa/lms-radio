import { CreateCourseSchema, formatInr, type InstructorCourseRow } from '@obgyn/types';
import { useFocusEffect } from '@react-navigation/native';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { ChevronRight, Plus, X } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import { CourseThumbnail } from '../../components/CourseThumbnail';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  EmptyState,
  LoadingView,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorCourses'>;

export function InstructorCoursesScreen({ navigation }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [courses, setCourses] = useState<InstructorCourseRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      setCourses(await instructorApi.courses());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load courses.');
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

  const createCourse = async () => {
    setCreateError(null);
    const parsed = CreateCourseSchema.safeParse({ title: titleInput });
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Title must be at least 5 characters.');
      return;
    }
    setCreating(true);
    try {
      const created = await instructorApi.createCourse(parsed.data.title);
      setCreateOpen(false);
      setTitleInput('');
      navigation.navigate('InstructorCourseEditor', {
        courseId: created.id,
        title: created.title,
        initialTab: 'details',
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create course.');
    } finally {
      setCreating(false);
    }
  };

  if (loading && courses.length === 0) return <LoadingView label="Loading your courses…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.topRow}>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
          {courses.length} {courses.length === 1 ? 'course' : 'courses'}
        </Text>
        <AppButton
          title="Create course"
          icon={<Plus size={16} color={palette.primaryForeground} />}
          onPress={() => {
            setCreateError(null);
            setTitleInput('');
            setCreateOpen(true);
          }}
        />
      </View>

      {error ? <Banner message={error} /> : null}

      {courses.length === 0 ? (
        <EmptyState
          title="No courses yet"
          subtitle="Create a draft course to build chapters, upload lessons and configure quizzes."
        />
      ) : (
        courses.map((c) => {
          const priceLabel = c.isFree
            ? 'Free'
            : formatInr(c.discountPricePaise ?? c.pricePaise);
          return (
            <TouchableOpacity
              key={c.id}
              activeOpacity={0.86}
              onPress={() =>
                navigation.navigate('InstructorCourseEditor', { courseId: c.id, title: c.title })
              }
            >
              <Card>
                <CourseThumbnail
                  slug={c.slug}
                  title={c.title}
                  thumbnailAssetId={c.thumbnailAssetId}
                  compact
                />
                <View style={styles.rowBetween}>
                  <View style={styles.badges}>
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
                    <Badge label={c.myRole} tone="accent" />
                    <Badge label={priceLabel} />
                  </View>
                  <ChevronRight size={18} color={palette.mutedForeground} />
                </View>

                <Text style={{ color: palette.foreground, fontSize: 16, fontFamily: 'Inter_600SemiBold' }}>
                  {c.title}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {c.lessonCount} lessons · {c.studentCount} students · Updated {formatDateTime(c.updatedAt)}
                </Text>

                {c.changesRequested ? (
                  <Banner
                    tone="destructive"
                    message={`Changes requested: ${c.changesRequested.note ?? 'Check review notes'}`}
                  />
                ) : null}
              </Card>
            </TouchableOpacity>
          );
        })
      )}

      <Modal visible={createOpen} animationType="slide" onRequestClose={() => setCreateOpen(false)}>
        <View
          style={[
            styles.modalRoot,
            {
              backgroundColor: palette.background,
              paddingTop: insets.top + 8,
              paddingBottom: insets.bottom + 8,
            },
          ]}
        >
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Create a new course</Text>
            <TouchableOpacity onPress={() => setCreateOpen(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
              Start with the course title. You can add chapters, videos, PDFs, quizzes, pricing and cover art right after.
            </Text>
            {createError ? <Banner message={createError} /> : null}
            <AppInput
              label="Course title *"
              value={titleInput}
              onChangeText={setTitleInput}
              placeholder="e.g. First Trimester Fetal Neurosonography"
              autoCapitalize="sentences"
            />
            <AppButton
              title="Create draft course"
              loading={creating}
              onPress={() => void createCourse()}
            />
          </AppScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, flex: 1 },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: 'Inter_700Bold' },
  modalBody: { padding: 16, gap: 14, paddingBottom: 40 },
});
