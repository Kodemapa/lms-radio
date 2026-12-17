import { canEditCourse, ownsCourse, type InstructorCourse } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { ArrowLeft, ArrowRight, Check, Lock, Pencil } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppButton,
  Badge,
  Banner,
  Card,
  LoadingView,
  ProgressBar,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { radii, usePalette } from '../../theme/tokens';
import { BankTab, EntranceTab } from './editor/BankEntranceTab';
import { CurriculumTab } from './editor/CurriculumTab';
import { DetailsTab } from './editor/DetailsTab';
import { CertificateDesignTab, PricingTab } from './editor/PricingCertTab';
import {
  AnalyticsTab,
  CourseLiveTab,
  PublishTab,
  ReportsTab,
  StudentsTab,
  TeamTab,
  TrashTab,
} from './editor/StudentsPublishTab';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorCourseEditor'>;
type BuildTab = 'details' | 'curriculum' | 'bank' | 'entrance' | 'certDesign' | 'pricing' | 'publish';
type TeachTab = 'live' | 'students' | 'reports' | 'analytics' | 'team' | 'trash';
type StudioTab = BuildTab | TeachTab;

const BUILD_STEPS: readonly { key: BuildTab; label: string; ownerOnly?: boolean }[] = [
  { key: 'details', label: 'Details' },
  { key: 'curriculum', label: 'Curriculum' },
  { key: 'bank', label: 'Question bank' },
  { key: 'entrance', label: 'Entrance test' },
  { key: 'certDesign', label: 'Certificate' },
  { key: 'pricing', label: 'Pricing', ownerOnly: true },
  { key: 'publish', label: 'Publish', ownerOnly: true },
];

const TEACH_TABS: readonly { key: TeachTab; label: string; editOnly?: boolean }[] = [
  { key: 'live', label: 'Live classes' },
  { key: 'students', label: 'Students' },
  { key: 'reports', label: 'Reports' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'team', label: 'Team' },
  { key: 'trash', label: 'Trash', editOnly: true },
];

export function InstructorCourseEditorScreen({ route, navigation }: Props) {
  const { courseId, title, initialTab } = route.params;
  const palette = usePalette();
  const [course, setCourse] = useState<InstructorCourse | null>(null);
  const [tab, setTab] = useState<StudioTab>(initialTab ?? 'details');
  const [lastStep, setLastStep] = useState<BuildTab>('details');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        setError(null);
        if (title) navigation.setOptions({ title });
        const loaded = await instructorApi.course(courseId);
        setCourse(loaded);
        navigation.setOptions({ title: loaded.title });
        if (!initialTab && !canEditCourse(loaded.myRole)) {
          setTab('students');
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load course studio.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [courseId, initialTab, navigation, title],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const editable = course ? canEditCourse(course.myRole) : false;
  const isOwner = course ? ownsCourse(course.myRole) : false;
  const locked = course ? course.status === 'IN_REVIEW' || course.status === 'RETIRED' : false;

  const buildSteps = useMemo(
    () => (editable ? BUILD_STEPS.filter((s) => isOwner || !s.ownerOnly) : []),
    [editable, isOwner],
  );
  const teachTabs = useMemo(
    () => TEACH_TABS.filter((t) => !t.editOnly || editable),
    [editable],
  );

  useEffect(() => {
    if (buildSteps.some((s) => s.key === tab)) {
      setLastStep(tab as BuildTab);
    }
  }, [buildSteps, tab]);

  if (loading && !course) return <LoadingView label="Loading course studio…" />;
  if (!course) {
    return (
      <Screen>
        <Banner message={error ?? 'Course unavailable.'} />
      </Screen>
    );
  }

  const stepIndex = Math.max(
    0,
    buildSteps.findIndex((s) => s.key === lastStep),
  );
  const onStep = buildSteps.some((s) => s.key === tab);
  const activeStepMeta = buildSteps[stepIndex];

  const selectTab = (next: StudioTab) => {
    setError(null);
    setNotice(null);
    setTab(next);
  };

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <View style={styles.headerMeta}>
        <Badge
          label={course.status}
          tone={
            course.status === 'PUBLISHED'
              ? 'success'
              : course.status === 'IN_REVIEW'
                ? 'primary'
                : 'neutral'
          }
        />
        <Badge label={`Role: ${course.myRole}`} tone="accent" />
      </View>

      {locked ? (
        <Card tone="accent">
          <View style={styles.inlineRow}>
            <Lock size={15} color={palette.accentDeep} />
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>
              Locked while in review or retired.
            </Text>
          </View>
        </Card>
      ) : course.status === 'PUBLISHED' && editable ? (
        <Card tone="wash">
          <View style={styles.inlineRow}>
            <Pencil size={15} color={palette.primary} />
            <Text style={{ color: palette.primary, fontSize: 13, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
              This course is published — saved changes update the live course.
            </Text>
          </View>
        </Card>
      ) : null}

      {course.myRole === 'ADMIN' ? (
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          Viewing as Admin (review/grading access; only course instructors edit content).
        </Text>
      ) : null}

      {/* Setup Steps Progress Card matching desktop CourseEditor */}
      {buildSteps.length > 0 ? (
        <Card>
          <View style={styles.rowBetween}>
            <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
              Step {stepIndex + 1} of {buildSteps.length}: {activeStepMeta?.label ?? ''}
            </Text>
            <View style={styles.inlineRow}>
              {onStep ? (
                <>
                  <AppButton
                    title="Prev"
                    variant="outline"
                    icon={<ArrowLeft size={13} color={palette.primary} />}
                    disabled={stepIndex === 0}
                    onPress={() => selectTab(buildSteps[stepIndex - 1]!.key)}
                  />
                  {stepIndex < buildSteps.length - 1 ? (
                    <AppButton
                      title="Next step"
                      icon={<ArrowRight size={13} color={palette.primaryForeground} />}
                      onPress={() => selectTab(buildSteps[stepIndex + 1]!.key)}
                    />
                  ) : null}
                </>
              ) : (
                <AppButton
                  title="Back to setup"
                  variant="outline"
                  onPress={() => selectTab(lastStep)}
                />
              )}
            </View>
          </View>

          <ProgressBar percent={Math.round(((stepIndex + 1) / buildSteps.length) * 100)} />

          <AppScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.tabsScroll}
            contentContainerStyle={styles.tabsRow}
          >
            {buildSteps.map((s, idx) => {
              const active = tab === s.key;
              const passed = idx < stepIndex;
              return (
                <TouchableOpacity
                  key={s.key}
                  onPress={() => selectTab(s.key)}
                  style={[
                    styles.tabChip,
                    {
                      backgroundColor: active ? palette.primary : palette.muted,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.stepDot,
                      {
                        borderColor: active
                          ? palette.primaryForeground
                          : passed
                            ? palette.primary
                            : palette.mutedForeground,
                        backgroundColor: passed && !active ? palette.primary : 'transparent',
                      },
                    ]}
                  >
                    {passed && !active ? (
                      <Check size={10} color={palette.primaryForeground} />
                    ) : (
                      <Text
                        style={{
                          fontSize: 10,
                          fontFamily: 'Inter_600SemiBold',
                          color: active ? palette.primaryForeground : palette.foreground,
                        }}
                      >
                        {idx + 1}
                      </Text>
                    )}
                  </View>
                  <Text
                    style={{
                      color: active ? palette.primaryForeground : palette.foreground,
                      fontSize: 12,
                      fontFamily: 'Inter_600SemiBold',
                    }}
                  >
                    {s.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </AppScrollView>
        </Card>
      ) : null}

      {/* Manage Course / Teaching Tools row */}
      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabsRow}
      >
        {teachTabs.map((t) => {
          const active = tab === t.key;
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => selectTab(t.key)}
              style={[
                styles.tabChip,
                {
                  backgroundColor: active ? palette.secondary : palette.card,
                  borderColor: active ? palette.secondary : palette.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? palette.secondaryForeground : palette.foreground,
                  fontSize: 12,
                  fontFamily: 'Inter_600SemiBold',
                }}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </AppScrollView>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {tab === 'details' ? (
        <DetailsTab
          course={course}
          locked={locked}
          onSaved={(updated) => {
            setCourse(updated);
            setTab('curriculum');
          }}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}
      {tab === 'curriculum' ? (
        <CurriculumTab
          course={course}
          locked={locked}
          onCourseChange={setCourse}
          navigation={navigation}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}
      {tab === 'bank' ? (
        <BankTab course={course} locked={locked} onNotice={setNotice} onError={setError} />
      ) : null}
      {tab === 'entrance' ? (
        <EntranceTab course={course} locked={locked} onNotice={setNotice} onError={setError} />
      ) : null}
      {tab === 'certDesign' ? (
        <CertificateDesignTab course={course} locked={locked} onNotice={setNotice} onError={setError} />
      ) : null}
      {tab === 'pricing' ? (
        <PricingTab
          course={course}
          locked={locked}
          onCourseChange={setCourse}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}
      {tab === 'publish' ? (
        <PublishTab
          course={course}
          onCourseChange={setCourse}
          onDeleted={() => navigation.goBack()}
          navigation={navigation}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}
      {tab === 'live' ? (
        <CourseLiveTab course={course} navigation={navigation} onError={setError} />
      ) : null}
      {tab === 'students' ? (
        <StudentsTab course={course} navigation={navigation} onError={setError} />
      ) : null}
      {tab === 'reports' ? <ReportsTab course={course} onError={setError} /> : null}
      {tab === 'analytics' ? <AnalyticsTab course={course} onError={setError} /> : null}
      {tab === 'team' ? <TeamTab course={course} onNotice={setNotice} onError={setError} /> : null}
      {tab === 'trash' ? (
        <TrashTab
          course={course}
          locked={locked}
          onCourseChange={setCourse}
          onNotice={setNotice}
          onError={setError}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerMeta: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  tabsScroll: { flexGrow: 0, flexShrink: 0 },
  tabsRow: { gap: 8, paddingVertical: 2 },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  stepDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
