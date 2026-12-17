import {
  InviteCollaboratorSchema,
  STUDENT_SORTS,
  ownsCourse,
  submissionProblems,
  type AssessmentReport,
  type AssessmentSummary,
  type Collaborator,
  type CollaboratorRole,
  type CourseAnalytics,
  type CourseStudents,
  type DayCount,
  type InstructorCourse,
  type LiveClassSummary,
  type SubmissionProblem,
  type TrashItem,
} from '@obgyn/types';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Plus,
  Radio,
  RotateCcw,
  Send,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { instructorApi } from '../../../api/instructor-endpoints';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  EmptyState,
  ProgressBar,
} from '../../../components/ui';
import { type AppStackParamList } from '../../../navigation/types';
import { radii, usePalette } from '../../../theme/tokens';
import { formatDateTime } from '../../../utils/format';

type Nav = NativeStackNavigationProp<AppStackParamList>;

const PROBLEM_LABELS: Record<SubmissionProblem, string> = {
  TITLE: 'Add a course title of at least 5 characters.',
  SHORT_DESCRIPTION: 'Write a short description of at least 20 characters.',
  CATEGORY: 'Choose a category in Details.',
  THUMBNAIL: 'Upload a course thumbnail in Details.',
  LEARNINGS: 'Add at least one thing learners will learn.',
  NO_LESSONS: 'Add at least one lesson in Curriculum.',
  MEDIA_MISSING: 'Upload a de-identified file for every video and reading lesson.',
  QUIZ_EMPTY: 'Add at least one question to every quiz.',
  ASSIGNMENT_EMPTY: 'Write instructions for every assignment.',
  PRICING: 'Fix pricing: paid courses cost at least ₹1 and discount < price.',
  PCPNDT: 'Remove content about determining fetal sex (PC-PNDT Act).',
};

export function PublishTab({
  course,
  onCourseChange,
  onDeleted,
  navigation,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  onCourseChange: (next: InstructorCourse) => void;
  onDeleted: () => void;
  navigation: Nav;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const owner = ownsCourse(course.myRole);
  const [busy, setBusy] = useState(false);

  const { problems, pcpndtMatches } = submissionProblems({
    ...course,
    chapters: course.chapters.map((chapter) => ({
      ...chapter,
      lessons: chapter.lessons.map((lesson) => ({ ...lesson, media: lesson.media })),
    })),
  });

  const submitForReview = async () => {
    onError(null);
    onNotice(null);
    setBusy(true);
    try {
      onCourseChange(await instructorApi.submitCourse(course.id));
      onNotice('Submitted for review. We will publish it once approved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to submit course.');
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async () => {
    setBusy(true);
    try {
      onCourseChange(await instructorApi.withdrawCourse(course.id));
      onNotice('Withdrawn from review back to DRAFT.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to withdraw.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert('Delete draft course?', `Permanently delete "${course.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await instructorApi.deleteCourse(course.id);
              onDeleted();
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Only unused drafts can be deleted.');
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={{ gap: 12 }}>
      {course.status === 'PUBLISHED' ? (
        <Card tone="wash">
          <View style={styles.rowIcon}>
            <CheckCircle2 size={22} color={palette.success} />
            <Text style={[styles.heading, { color: palette.foreground }]}>Your course is published</Text>
          </View>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Edits update the published course live.
          </Text>
          <AppButton
            title="Open public course page"
            variant="outline"
            icon={<ExternalLink size={14} color={palette.primary} />}
            onPress={() => navigation.navigate('CourseDetail', { slug: course.slug })}
          />
        </Card>
      ) : course.status === 'IN_REVIEW' ? (
        <Card tone="wash">
          <View style={styles.rowIcon}>
            <Clock size={20} color={palette.primary} />
            <Text style={[styles.heading, { color: palette.foreground }]}>Submitted for review</Text>
          </View>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Our team is reviewing clinical accuracy & PC-PNDT compliance.
          </Text>
          {owner ? (
            <AppButton title="Withdraw from review" variant="outline" loading={busy} onPress={() => void withdraw()} />
          ) : null}
        </Card>
      ) : (
        <Card>
          <Text style={[styles.heading, { color: palette.foreground }]}>Submit for review</Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Our team reviews every course for accuracy and PC-PNDT compliance before publishing.
          </Text>
          {course.reviewNote ? (
            <Banner tone="destructive" message={`Reviewer note: ${course.reviewNote}`} />
          ) : null}

          <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold', marginTop: 4 }}>
            Before you submit
          </Text>
          {problems.length === 0 ? (
            <View style={styles.rowIcon}>
              <CheckCircle2 size={16} color={palette.success} />
              <Text style={{ color: palette.success, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                Everything is ready to submit.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 6 }}>
              {problems.map((p) => (
                <View key={p} style={styles.problemRow}>
                  <AlertCircle size={15} color={palette.destructive} />
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>
                    {PROBLEM_LABELS[p]}
                    {p === 'PCPNDT' && pcpndtMatches.length > 0 ? ` (${pcpndtMatches.join(', ')})` : ''}
                  </Text>
                </View>
              ))}
            </View>
          )}

          {owner ? (
            <>
              <AppButton
                title="Submit for review"
                icon={<Send size={14} color={palette.primaryForeground} />}
                disabled={problems.length > 0}
                loading={busy}
                onPress={() => void submitForReview()}
              />
              <AppButton
                title="Delete draft course"
                variant="destructive"
                icon={<Trash2 size={14} color={palette.destructiveForeground} />}
                onPress={confirmDelete}
              />
            </>
          ) : null}
        </Card>
      )}

      {course.reviewHistory.length > 0 ? (
        <Card>
          <Text style={[styles.heading, { color: palette.foreground }]}>Review history</Text>
          {course.reviewHistory.map((ev) => (
            <View key={ev.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                {ev.kind} · {ev.actorName ?? 'System'}
              </Text>
              {ev.note ? <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{ev.note}</Text> : null}
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{formatDateTime(ev.createdAt)}</Text>
            </View>
          ))}
        </Card>
      ) : null}
    </View>
  );
}

export function CourseLiveTab({
  course,
  navigation,
  onError,
}: {
  course: InstructorCourse;
  navigation: Nav;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const [classes, setClasses] = useState<LiveClassSummary[]>([]);

  const load = useCallback(async () => {
    try {
      const list = await instructorApi.courseLiveClasses(course.id);
      setClasses(list.items);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load course live classes.');
    }
  }, [course.id, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.rowBetween}>
        <Text style={[styles.heading, { color: palette.foreground }]}>
          Course live classes ({classes.length})
        </Text>
        <AppButton
          title="Schedule / manage"
          icon={<Plus size={14} color={palette.primaryForeground} />}
          onPress={() => navigation.navigate('InstructorLiveClasses')}
        />
      </View>

      {classes.length === 0 ? (
        <EmptyState
          title="No live classes for this course"
          subtitle="Tap Schedule / manage to create Zoom masterclasses linked to this course."
        />
      ) : (
        classes.map((cls) => (
          <Card key={cls.id}>
            <View style={styles.rowBetween}>
              <Badge label={cls.status} tone={cls.status === 'LIVE' ? 'destructive' : 'primary'} />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {formatDateTime(cls.startsAt)} · {cls.durationMin}m
              </Text>
            </View>
            <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>{cls.title}</Text>
            <AppButton
              title={cls.status === 'LIVE' ? 'Host classroom' : 'Open classroom'}
              variant="secondary"
              icon={<Radio size={14} color={palette.primary} />}
              onPress={() =>
                navigation.navigate('LiveClassroom', { liveClassId: cls.id, title: cls.title })
              }
            />
          </Card>
        ))
      )}
    </View>
  );
}

export function StudentsTab({
  course,
  navigation,
  onError,
}: {
  course: InstructorCourse;
  navigation: Nav;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<(typeof STUDENT_SORTS)[number]>('recent');
  const [students, setStudents] = useState<CourseStudents | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    void instructorApi
      .students(course.id, { q: q.trim() || undefined, sort, page: 1, pageSize: 25 })
      .then(setStudents)
      .catch((err) => onError(err instanceof Error ? err.message : 'Unable to load students.'));
  }, [course.id, onError, q, sort]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const csv = await instructorApi.studentsCsv(course.id);
      await Share.share({ title: `${course.slug}-students.csv`, message: csv });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card>
      <View style={styles.rowBetween}>
        <View style={styles.rowIcon}>
          <Users size={16} color={palette.primary} />
          <Text style={[styles.heading, { color: palette.foreground }]}>
            Students ({students?.total ?? 0})
          </Text>
        </View>
        <AppButton
          title="Export CSV"
          variant="outline"
          icon={<Download size={13} color={palette.primary} />}
          loading={exporting}
          onPress={() => void exportCsv()}
        />
      </View>
      <AppInput label="Search students" value={q} onChangeText={setQ} placeholder="Filter by name…" />
      <View style={styles.chipsWrap}>
        {STUDENT_SORTS.map((s) => (
          <TouchableOpacity
            key={s}
            onPress={() => setSort(s)}
            style={[
              styles.chip,
              {
                backgroundColor: sort === s ? palette.primary : palette.muted,
                borderColor: sort === s ? palette.primary : palette.border,
              },
            ]}
          >
            <Text style={{ color: sort === s ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              {s}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {!students || students.items.length === 0 ? (
        <EmptyState title="No enrolled students yet" />
      ) : (
        students.items.map((st) => (
          <TouchableOpacity
            key={st.userId}
            onPress={() =>
              navigation.navigate('InstructorStudentReport', {
                courseId: course.id,
                userId: st.userId,
                studentName: st.displayName,
              })
            }
            style={[styles.subRow, { borderTopColor: palette.border }]}
          >
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
                  {st.displayName}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {st.email ?? '—'} · {st.progressPercent}% ({st.completedLessons}/{st.totalLessons})
                </Text>
              </View>
              <ChevronRight size={16} color={palette.mutedForeground} />
            </View>
          </TouchableOpacity>
        ))
      )}
    </Card>
  );
}

export function ReportsTab({
  course,
  onError,
}: {
  course: InstructorCourse;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const [assessments, setAssessments] = useState<AssessmentSummary[]>([]);
  const [selectedReport, setSelectedReport] = useState<AssessmentReport | null>(null);

  useEffect(() => {
    void instructorApi
      .assessments(course.id)
      .then(setAssessments)
      .catch((err) => onError(err instanceof Error ? err.message : 'Unable to load reports.'));
  }, [course.id, onError]);

  return (
    <Card>
      <Text style={[styles.heading, { color: palette.foreground }]}>Assessment reports</Text>
      {assessments.length === 0 ? (
        <EmptyState title="No quizzes, DICOM cases or entrance test yet" />
      ) : (
        assessments.map((a) => (
          <TouchableOpacity
            key={a.lessonId ?? 'entrance'}
            onPress={() =>
              void instructorApi
                .assessmentReport(course.id, a.lessonId)
                .then(setSelectedReport)
                .catch((err) => onError(String(err)))
            }
            style={[styles.subRow, { borderTopColor: palette.border }]}
          >
            <View style={styles.rowBetween}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                {a.title} ({a.kind})
              </Text>
              <Badge
                label={a.averageBestScore !== null ? `Avg ${a.averageBestScore}%` : `${a.attempts} attempts`}
                tone="primary"
              />
            </View>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              {a.passedLearners}/{a.learners} passed · Pass mark {a.passPercent}%
            </Text>
          </TouchableOpacity>
        ))
      )}

      {selectedReport ? (
        <View style={[styles.reportBox, { backgroundColor: palette.muted, borderColor: palette.border }]}>
          <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
            {selectedReport.summary.title} — Item analysis
          </Text>
          {selectedReport.items.map((it) => (
            <Text key={it.id} style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
              • {it.label}: {it.correctPercent}% correct ({it.answered} answered)
            </Text>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

export function AnalyticsTab({
  course,
  onError,
}: {
  course: InstructorCourse;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const [analytics, setAnalytics] = useState<CourseAnalytics | null>(null);

  useEffect(() => {
    void instructorApi
      .analytics(course.id)
      .then(setAnalytics)
      .catch((err) => onError(err instanceof Error ? err.message : 'Unable to load analytics.'));
  }, [course.id, onError]);

  if (!analytics) return <EmptyState title="Loading analytics…" />;

  return (
    <Card tone="wash">
      <View style={styles.rowIcon}>
        <BarChart3 size={16} color={palette.primary} />
        <Text style={[styles.heading, { color: palette.foreground }]}>Analytics funnel</Text>
      </View>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
        {analytics.enrolled} enrolled · {analytics.started} started · {analytics.completedAll} completed ·{' '}
        {analytics.certificates} certificates · {analytics.activeLast7Days} active (7d)
      </Text>
      <MiniEnrolChart data={analytics.enrolmentsByDay} color={palette.primary} />
      {analytics.lessons.map((l) => (
        <View key={l.lessonId} style={{ gap: 4 }}>
          <View style={styles.rowBetween}>
            <Text style={{ color: palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold', flex: 1 }} numberOfLines={1}>
              {l.title}
            </Text>
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{l.completionPercent}%</Text>
          </View>
          <ProgressBar percent={l.completionPercent} />
        </View>
      ))}
    </Card>
  );
}

function MiniEnrolChart({ data, color }: { data: DayCount[]; color: string }) {
  const palette = usePalette();
  const max = Math.max(1, ...data.map((d) => d.count));
  const width = 280;
  const height = 40;
  const barW = width / Math.max(1, data.length);
  return (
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
  );
}

export function TeamTab({
  course,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const owner = ownsCourse(course.myRole);
  const [team, setTeam] = useState<Collaborator[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<CollaboratorRole>('EDITOR');
  const [busy, setBusy] = useState(false);

  const loadTeam = useCallback(async () => {
    try {
      setTeam(await instructorApi.collaborators(course.id));
    } catch {
      // Non-fatal
    }
  }, [course.id]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const invite = async () => {
    onError(null);
    const parsed = InviteCollaboratorSchema.safeParse({ email, role });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Enter a valid faculty email.');
      return;
    }
    setBusy(true);
    try {
      setTeam(await instructorApi.inviteCollaborator(course.id, parsed.data.email, parsed.data.role));
      setEmail('');
      onNotice(`Invited ${parsed.data.email} as ${parsed.data.role}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to invite co-instructor.');
    } finally {
      setBusy(false);
    }
  };

  const removeCollab = async (id: string) => {
    try {
      await instructorApi.removeCollaborator(course.id, id);
      await loadTeam();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to remove collaborator.');
    }
  };

  return (
    <Card>
      <Text style={[styles.heading, { color: palette.foreground }]}>Co-instructors ({team.length})</Text>
      {team.map((c) => (
        <View key={c.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
                {c.user.displayName}
              </Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {c.user.email ?? '—'} · {c.role} · {c.status}
              </Text>
            </View>
            {owner ? (
              <TouchableOpacity onPress={() => void removeCollab(c.id)} style={{ padding: 6 }}>
                <Trash2 size={15} color={palette.destructive} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ))}

      {owner ? (
        <>
          <AppInput label="Faculty email to invite" value={email} onChangeText={setEmail} keyboardType="email-address" />
          <View style={styles.chipsWrap}>
            {(['EDITOR', 'GRADER'] as CollaboratorRole[]).map((r) => (
              <TouchableOpacity
                key={r}
                onPress={() => setRole(r)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: role === r ? palette.primary : palette.muted,
                    borderColor: role === r ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={{ color: role === r ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                  {r}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <AppButton
            title="Send co-instructor invite"
            icon={<UserPlus size={14} color={palette.primaryForeground} />}
            loading={busy}
            onPress={() => void invite()}
          />
        </>
      ) : null}
    </Card>
  );
}

export function TrashTab({
  course,
  locked,
  onCourseChange,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onCourseChange: (next: InstructorCourse) => void;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const [trash, setTrash] = useState<TrashItem[]>([]);

  const load = useCallback(async () => {
    try {
      setTrash(await instructorApi.trash(course.id));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load trash.');
    }
  }, [course.id, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const restore = async (item: TrashItem) => {
    const kind = item.kind === 'CHAPTER' ? 'chapter' : 'lesson';
    try {
      onCourseChange(await instructorApi.restoreTrash(kind, item.id));
      await load();
      onNotice(`Restored "${item.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const purge = async (item: TrashItem) => {
    const kind = item.kind === 'CHAPTER' ? 'chapter' : 'lesson';
    try {
      await instructorApi.purgeTrash(kind, item.id);
      await load();
      onNotice(`Permanently deleted "${item.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <Card>
      <Text style={[styles.heading, { color: palette.foreground }]}>Trash ({trash.length})</Text>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
        Deleted chapters and lessons are kept for 30 days before automatic purge.
      </Text>
      {trash.length === 0 ? (
        <EmptyState title="Trash is empty" />
      ) : (
        trash.map((item) => (
          <View key={item.id} style={[styles.subRow, { borderTopColor: palette.border }]}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
                  {item.title} ({item.kind})
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  Deleted {formatDateTime(item.deletedAt)}
                </Text>
              </View>
              {!locked ? (
                <View style={styles.rowIcon}>
                  <TouchableOpacity onPress={() => void restore(item)} style={{ padding: 6 }}>
                    <RotateCcw size={16} color={palette.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => void purge(item)} style={{ padding: 6 }}>
                    <Trash2 size={16} color={palette.destructive} />
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </View>
        ))
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  problemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 11, paddingVertical: 6 },
  subRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 3 },
  reportBox: { borderWidth: 1, borderRadius: radii.md, padding: 10, gap: 4, marginTop: 4 },
});
