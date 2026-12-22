import {
  AUTHORABLE_LESSON_KINDS,
  ChapterInputSchema,
  ExamSettingsSchema,
  LessonInputSchema,
  canEditCourse,
  type InstructorChapter,
  type InstructorCourse,
  type InstructorLesson,
  type TrashItem,
} from '@obgyn/types';
import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as DocumentPicker from 'expo-document-picker';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Edit2,
  FileUp,
  FolderPlus,
  HelpCircle,
  Plus,
  RotateCcw,
  Scan,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi, uploadInstructorFile } from '../../../api/instructor-endpoints';
import { AppScrollView } from '../../../components/AppScrollView';
import { AppBackdrop, AppButton, AppInput, Badge, Banner, Card } from '../../../components/ui';
import { type AppStackParamList } from '../../../navigation/types';
import { fonts, radii, softShadowStyle, typography, usePalette } from '../../../theme/tokens';
import { formatDurationShort } from '../../../utils/format';
import { DateTimeField } from '../../../components/DateTimeField';

type Nav = NativeStackNavigationProp<AppStackParamList>;
type LessonKindOption = 'VIDEO' | 'PDF' | 'QUIZ' | 'ASSIGNMENT' | 'IMAGING';

const LESSON_KIND_OPTIONS: readonly { value: LessonKindOption; label: string }[] = [
  { value: 'VIDEO', label: 'Video' },
  { value: 'PDF', label: 'PDF' },
  { value: 'QUIZ', label: 'Quiz' },
  { value: 'ASSIGNMENT', label: 'Assignment' },
  { value: 'IMAGING', label: 'Imaging' },
];

const LESSON_KIND_LABELS: Record<LessonKindOption, string> = {
  VIDEO: 'Video',
  PDF: 'PDF',
  QUIZ: 'Quiz',
  ASSIGNMENT: 'Assignment',
  IMAGING: 'Imaging',
};

export function CurriculumTab({
  course,
  locked,
  onCourseChange,
  navigation,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onCourseChange: (next: InstructorCourse) => void;
  navigation: Nav;
  onNotice: (msg: string) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const editable = canEditCourse(course.myRole) && !locked;

  const [trash, setTrash] = useState<TrashItem[]>([]);
  const [showTrash, setShowTrash] = useState(false);

  // Chapter modal
  const [chModal, setChModal] = useState(false);
  const [editingCh, setEditingCh] = useState<InstructorChapter | null>(null);
  const [chTitle, setChTitle] = useState('');
  const [chDesc, setChDesc] = useState('');
  const [saving, setSaving] = useState(false);

  // Lesson modal
  const [lsModal, setLsModal] = useState(false);
  const [lsChapterId, setLsChapterId] = useState<string>('');
  const [editingLs, setEditingLs] = useState<InstructorLesson | null>(null);
  const [lsTitle, setLsTitle] = useState('');
  const [lsDesc, setLsDesc] = useState('');
  const [lsKind, setLsKind] = useState<LessonKindOption>('VIDEO');
  const [lsKindOpen, setLsKindOpen] = useState(false);
  const [lsPreview, setLsPreview] = useState(false);
  const [lsSkippable, setLsSkippable] = useState(true);
  const [lsMediaId, setLsMediaId] = useState<string | null>(null);
  const [lsMediaLabel, setLsMediaLabel] = useState<string | null>(null);
  const [lsDeidentified, setLsDeidentified] = useState(false);
  const [lsPassPercent, setLsPassPercent] = useState('70');
  const [lsInstructions, setLsInstructions] = useState('');
  const [lsPoints, setLsPoints] = useState('10');
  const [lsSubImage, setLsSubImage] = useState(true);
  const [lsSubPdf, setLsSubPdf] = useState(true);

  // Exam settings on QUIZ lessons
  const [lsExamEnabled, setLsExamEnabled] = useState(false);
  const [lsExamDuration, setLsExamDuration] = useState('45');
  const [lsExamOpens, setLsExamOpens] = useState('');
  const [lsExamCloses, setLsExamCloses] = useState('');
  const [lsExamProctored, setLsExamProctored] = useState(true);
  const [lsExamAi, setLsExamAi] = useState(true);
  const [lsExamAutoWarn, setLsExamAutoWarn] = useState(false);
  const [lsExamMaxWarn, setLsExamMaxWarn] = useState('3');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [lsModalError, setLsModalError] = useState<string | null>(null);

  const loadTrash = useCallback(async () => {
    try {
      setTrash(await instructorApi.trash(course.id));
    } catch {
      // Non-fatal
    }
  }, [course.id]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const openAddChapter = () => {
    setEditingCh(null);
    setChTitle('');
    setChDesc('');
    setChModal(true);
  };

  const openEditChapter = (ch: InstructorChapter) => {
    setEditingCh(ch);
    setChTitle(ch.title);
    setChDesc(ch.description ?? '');
    setChModal(true);
  };

  const saveChapter = async () => {
    onError(null);
    const parsed = ChapterInputSchema.safeParse({
      title: chTitle.trim(),
      description: chDesc.trim() || null,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Invalid chapter details.');
      return;
    }
    setSaving(true);
    try {
      const updated = editingCh
        ? await instructorApi.updateChapter(editingCh.id, parsed.data)
        : await instructorApi.addChapter(course.id, parsed.data);
      onCourseChange(updated);
      setChModal(false);
      onNotice(editingCh ? 'Chapter updated.' : 'Chapter added.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save chapter.');
    } finally {
      setSaving(false);
    }
  };

  const moveChapter = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= course.chapters.length) return;
    const ids = course.chapters.map((c) => c.id);
    const [moved] = ids.splice(idx, 1);
    if (!moved) return;
    ids.splice(target, 0, moved);
    try {
      onCourseChange(await instructorApi.reorderChapters(course.id, ids));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to reorder chapters.');
    }
  };

  const deleteChapter = (ch: InstructorChapter) => {
    Alert.alert('Delete chapter?', `Move "${ch.title}" and its lessons to trash?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move to trash',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              onCourseChange(await instructorApi.deleteChapter(ch.id));
              await loadTrash();
              onNotice(`Moved "${ch.title}" to trash.`);
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Unable to delete chapter.');
            }
          })();
        },
      },
    ]);
  };

  const openAddLesson = (chapterId: string) => {
    setLsChapterId(chapterId);
    setEditingLs(null);
    setLsTitle('');
    setLsDesc('');
    setLsKind('VIDEO');
    setLsPreview(false);
    setLsSkippable(true);
    setLsMediaId(null);
    setLsMediaLabel(null);
    setLsDeidentified(false);
    setLsPassPercent('70');
    setLsInstructions('');
    setLsPoints('10');
    setLsSubImage(true);
    setLsSubPdf(true);
    setLsExamEnabled(false);
    setLsExamDuration('45');
    setLsExamOpens('');
    setLsExamCloses('');
    setLsExamProctored(true);
    setLsExamAi(true);
    setLsExamAutoWarn(false);
    setLsExamMaxWarn('3');
    setLsModalError(null);
    setLsKindOpen(false);
    setLsModal(true);
  };
  const openEditLesson = (chapterId: string, l: InstructorLesson) => {
    setLsChapterId(chapterId);
    setEditingLs(l);
    setLsTitle(l.title);
    setLsDesc(l.description ?? '');
    const k = AUTHORABLE_LESSON_KINDS.includes(l.kind as (typeof AUTHORABLE_LESSON_KINDS)[number])
      ? (l.kind as LessonKindOption)
      : 'VIDEO';
    setLsKind(k);
    setLsPreview(l.isPreview);
    setLsSkippable(l.skippable);
    setLsMediaId(l.mediaAssetId);
    setLsMediaLabel(l.media?.originalName ?? (l.mediaAssetId ? `Uploaded (${l.mediaAssetId.slice(0, 8)})` : null));
    setLsDeidentified(l.media?.deidentified ?? false);
    setLsPassPercent(l.passPercent !== null ? String(l.passPercent) : '70');
    setLsInstructions(l.instructions ?? '');
    setLsPoints(l.points !== null ? String(l.points) : '10');
    setLsSubImage(l.submissionKinds.includes('IMAGE'));
    setLsSubPdf(l.submissionKinds.includes('PDF'));
    setLsExamEnabled(Boolean(l.exam));
    setLsExamDuration(l.exam ? String(l.exam.durationMin) : '45');
    setLsExamOpens(l.exam?.opensAt ?? '');
    setLsExamCloses(l.exam?.closesAt ?? '');
    setLsExamProctored(l.exam?.proctored ?? true);
    setLsExamAi(l.exam?.aiMonitoring ?? true);
    setLsExamAutoWarn(l.exam?.autoWarn ?? false);
    setLsExamMaxWarn(l.exam ? String(l.exam.maxWarnings) : '3');
    setLsModalError(null);
    setLsKindOpen(false);
    setLsModal(true);
  };

  const pickAndUploadLessonFile = async () => {
    setLsModalError(null);
    if (!lsDeidentified) {
      setLsModalError('Confirm patient identifiers have been removed (PC-PNDT/DPDP) before uploading.');
      return;
    }
    const wantVideo = lsKind === 'VIDEO';
    const res = await DocumentPicker.getDocumentAsync({
      type: wantVideo ? ['video/mp4', 'video/webm'] : 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    if (!asset) return;
    setUploadingMedia(true);
    try {
      const assetId = await uploadInstructorFile({
        uri: asset.uri,
        fileName: asset.name ?? (wantVideo ? 'lesson.mp4' : 'lesson.pdf'),
        mimeType: asset.mimeType ?? (wantVideo ? 'video/mp4' : 'application/pdf'),
        sizeBytes: asset.size ?? 1,
        kind: wantVideo ? 'VIDEO' : 'PDF',
        deidentified: true,
      });
      setLsMediaId(assetId);
      setLsMediaLabel(asset.name ?? assetId);
    } catch (err) {
      setLsModalError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingMedia(false);
    }
  };

  const saveLesson = async () => {
    setLsModalError(null);
    const subKinds: ('IMAGE' | 'PDF')[] = [];
    if (lsSubImage) subKinds.push('IMAGE');
    if (lsSubPdf) subKinds.push('PDF');

    let examPayload: ReturnType<typeof ExamSettingsSchema.parse> | null = null;
    if (lsKind === 'QUIZ' && lsExamEnabled) {
      const examParsed = ExamSettingsSchema.safeParse({
        opensAt: lsExamOpens.trim() ? new Date(lsExamOpens.trim()).toISOString() : null,
        closesAt: lsExamCloses.trim() ? new Date(lsExamCloses.trim()).toISOString() : null,
        durationMin: Number(lsExamDuration) || 45,
        proctored: lsExamProctored,
        aiMonitoring: lsExamAi,
        autoWarn: lsExamAutoWarn,
        maxWarnings: Number(lsExamMaxWarn) || 0,
      });
      if (!examParsed.success) {
        setLsModalError(examParsed.error.issues[0]?.message ?? 'Invalid exam settings.');
        return;
      }
      examPayload = examParsed.data;
    }

    const parsed = LessonInputSchema.safeParse({
      title: lsTitle.trim(),
      description: lsDesc.trim() || null,
      kind: lsKind,
      isPreview: lsPreview,
      mediaAssetId: lsKind === 'VIDEO' || lsKind === 'PDF' ? lsMediaId : null,
      skippable: lsSkippable,
      passPercent:
        lsKind === 'QUIZ' || lsKind === 'IMAGING' ? Number(lsPassPercent) || 70 : null,
      instructions: lsKind === 'ASSIGNMENT' ? lsInstructions.trim() || null : null,
      points: lsKind === 'ASSIGNMENT' ? Number(lsPoints) || 0 : null,
      submissionKinds: lsKind === 'ASSIGNMENT' ? (subKinds.length ? subKinds : ['PDF']) : [],
      exam: examPayload,
    });
    if (!parsed.success) {
      setLsModalError(parsed.error.issues[0]?.message ?? 'Invalid lesson fields.');
      return;
    }

    setSaving(true);
    try {
      const updated = editingLs
        ? await instructorApi.updateLesson(editingLs.id, parsed.data)
        : await instructorApi.addLesson(lsChapterId, parsed.data);
      onCourseChange(updated);
      setLsModal(false);
      onNotice(editingLs ? 'Lesson updated.' : 'Lesson added.');
    } catch (err) {
      setLsModalError(err instanceof Error ? err.message : 'Unable to save lesson.');
    } finally {
      setSaving(false);
    }
  };

  const moveLesson = async (chapter: InstructorChapter, idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= chapter.lessons.length) return;
    const ids = chapter.lessons.map((l) => l.id);
    const [moved] = ids.splice(idx, 1);
    if (!moved) return;
    ids.splice(target, 0, moved);
    try {
      onCourseChange(await instructorApi.reorderLessons(chapter.id, ids));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to reorder lessons.');
    }
  };

  const deleteLesson = (l: InstructorLesson) => {
    Alert.alert('Move lesson to trash?', `Move "${l.title}" to curriculum trash?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Move to trash',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              onCourseChange(await instructorApi.deleteLesson(l.id));
              await loadTrash();
              onNotice(`Moved "${l.title}" to trash.`);
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  const restoreTrashItem = async (item: TrashItem) => {
    try {
      const kind = item.kind === 'CHAPTER' ? 'chapter' : 'lesson';
      onCourseChange(await instructorApi.restoreTrash(kind, item.id));
      await loadTrash();
      onNotice(`Restored "${item.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Restore failed.');
    }
  };

  const purgeTrashItem = async (item: TrashItem) => {
    try {
      const kind = item.kind === 'CHAPTER' ? 'chapter' : 'lesson';
      await instructorApi.purgeTrash(kind, item.id);
      await loadTrash();
      onNotice(`Permanently deleted "${item.title}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Purge failed.');
    }
  };

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.rowBetween}>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>
          Chapters & lessons ({course.chapters.length})
        </Text>
        {editable ? (
          <AppButton
            title="Add chapter"
            icon={<FolderPlus size={14} color={palette.primaryForeground} />}
            onPress={openAddChapter}
          />
        ) : null}
      </View>

      {course.chapters.map((ch, cIdx) => (
        <Card key={ch.id}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                {cIdx + 1}. {ch.title}
              </Text>
              {ch.description ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{ch.description}</Text>
              ) : null}
            </View>
            {editable ? (
              <View style={styles.miniActions}>
                <TouchableOpacity
                  disabled={cIdx === 0}
                  onPress={() => void moveChapter(cIdx, -1)}
                  style={{ opacity: cIdx === 0 ? 0.35 : 1, padding: 6 }}
                >
                  <ArrowUp size={15} color={palette.foreground} />
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={cIdx === course.chapters.length - 1}
                  onPress={() => void moveChapter(cIdx, 1)}
                  style={{ opacity: cIdx === course.chapters.length - 1 ? 0.35 : 1, padding: 6 }}
                >
                  <ArrowDown size={15} color={palette.foreground} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => openEditChapter(ch)} style={{ padding: 6 }}>
                  <Edit2 size={15} color={palette.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => deleteChapter(ch)} style={{ padding: 6 }}>
                  <Trash2 size={15} color={palette.destructive} />
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {ch.lessons.map((l, lIdx) => (
            <View key={l.id} style={[styles.lessonCard, { backgroundColor: palette.muted, borderColor: palette.border }]}>
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                  {lIdx + 1}. {l.title}
                </Text>
                <View style={styles.miniActions}>
                  <Badge label={l.kind} tone="primary" />
                  {l.isPreview ? <Badge label="Preview" tone="accent" /> : null}
                  {l.exam ? <Badge label="Exam" tone="destructive" /> : null}
                </View>
              </View>

              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {l.durationSec ? `${formatDurationShort(l.durationSec)} · ` : ''}
                {l.kind === 'QUIZ' || l.kind === 'VIDEO'
                  ? `${l.questionCount} questions`
                  : l.kind === 'IMAGING'
                    ? 'DICOM ultrasound case'
                    : l.media?.originalName ?? (l.mediaAssetId ? 'Media attached' : 'No media yet')}
              </Text>

              <View style={styles.lessonTools}>
                {(l.kind === 'QUIZ' || l.kind === 'VIDEO') && editable ? (
                  <AppButton
                    title={l.kind === 'VIDEO' ? `Checkpoints (${l.questionCount})` : `Questions (${l.questionCount})`}
                    variant="secondary"
                    icon={<HelpCircle size={13} color={palette.primary} />}
                    onPress={() =>
                      navigation.navigate('InstructorLessonQuestions', {
                        lessonId: l.id,
                        courseId: course.id,
                        lessonTitle: l.title,
                        kind: l.kind === 'VIDEO' ? 'VIDEO' : 'QUIZ',
                      })
                    }
                  />
                ) : null}
                {l.kind === 'QUIZ' && l.exam ? (
                  <AppButton
                    title="Proctor console"
                    variant="plum"
                    icon={<ShieldAlert size={13} color={palette.secondaryForeground} />}
                    onPress={() => navigation.navigate('InstructorProctor', { lessonId: l.id, title: l.title })}
                  />
                ) : null}
                {l.kind === 'IMAGING' ? (
                  <AppButton
                    title="Imaging case"
                    variant="secondary"
                    icon={<Scan size={13} color={palette.primary} />}
                    onPress={() =>
                      navigation.navigate('InstructorImagingCase', {
                        lessonId: l.id,
                        courseId: course.id,
                        lessonTitle: l.title,
                      })
                    }
                  />
                ) : null}
                {editable ? (
                  <>
                    <AppButton
                      title="Edit"
                      variant="outline"
                      onPress={() => openEditLesson(ch.id, l)}
                    />
                    <TouchableOpacity
                      disabled={lIdx === 0}
                      onPress={() => void moveLesson(ch, lIdx, -1)}
                      style={{ opacity: lIdx === 0 ? 0.35 : 1, padding: 6 }}
                    >
                      <ArrowUp size={14} color={palette.foreground} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={lIdx === ch.lessons.length - 1}
                      onPress={() => void moveLesson(ch, lIdx, 1)}
                      style={{ opacity: lIdx === ch.lessons.length - 1 ? 0.35 : 1, padding: 6 }}
                    >
                      <ArrowDown size={14} color={palette.foreground} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => deleteLesson(l)} style={{ padding: 6 }}>
                      <Trash2 size={14} color={palette.destructive} />
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>
            </View>
          ))}

          {editable ? (
            <AppButton
              title="Add lesson"
              variant="outline"
              icon={<Plus size={14} color={palette.primary} />}
              onPress={() => openAddLesson(ch.id)}
            />
          ) : null}
        </Card>
      ))}

      {trash.length > 0 && editable ? (
        <Card muted>
          <TouchableOpacity onPress={() => setShowTrash((v) => !v)} style={styles.rowBetween}>
            <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
              Trash bin ({trash.length})
            </Text>
            <Text style={{ color: palette.primary, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              {showTrash ? 'Hide' : 'Show'}
            </Text>
          </TouchableOpacity>
          {showTrash
            ? trash.map((item) => (
                <View key={item.id} style={[styles.trashRow, { borderTopColor: palette.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                      {item.title} ({item.kind})
                    </Text>
                    {item.chapterTitle ? (
                      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                        From {item.chapterTitle}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity onPress={() => void restoreTrashItem(item)} style={{ padding: 6 }}>
                    <RotateCcw size={16} color={palette.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => void purgeTrashItem(item)} style={{ padding: 6 }}>
                    <Trash2 size={16} color={palette.destructive} />
                  </TouchableOpacity>
                </View>
              ))
            : null}
        </Card>
      ) : null}

      <Modal visible={chModal} animationType="slide" onRequestClose={() => setChModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>{editingCh ? 'Edit chapter' : 'Add chapter'}</Text>
            <TouchableOpacity onPress={() => setChModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <AppInput label="Chapter title *" value={chTitle} onChangeText={setChTitle} autoCapitalize="sentences" />
            <AppInput label="Description (optional)" value={chDesc} onChangeText={setChDesc} multiline autoCapitalize="sentences" />
            <AppButton title={editingCh ? 'Save chapter' : 'Add chapter'} loading={saving} onPress={() => void saveChapter()} />
          </AppScrollView>
        </View>
      </Modal>

      <Modal visible={lsModal} animationType="slide" onRequestClose={() => setLsModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>{editingLs ? 'Edit lesson' : 'Add lesson'}</Text>
            <TouchableOpacity onPress={() => setLsModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            {lsModalError ? <Banner message={lsModalError} /> : null}
            <AppInput label="Lesson title *" value={lsTitle} onChangeText={setLsTitle} autoCapitalize="sentences" />
            <AppInput label="Description (optional)" value={lsDesc} onChangeText={setLsDesc} multiline autoCapitalize="sentences" />

            <View style={styles.dropdownGroup}>
              <Text style={[styles.fieldLabel, { color: palette.foreground }]}>Lesson kind</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`Lesson kind: ${LESSON_KIND_LABELS[lsKind]}`}
                onPress={() => setLsKindOpen((open) => !open)}
                style={[
                  styles.dropdownTrigger,
                  softShadowStyle(palette, false),
                  {
                    backgroundColor: palette.card,
                    borderColor: lsKindOpen ? palette.primary : palette.border,
                  },
                ]}
              >
                <Text style={[styles.dropdownValue, { color: palette.foreground }]}>
                  {LESSON_KIND_LABELS[lsKind]}
                </Text>
                <ChevronDown
                  size={18}
                  color={lsKindOpen ? palette.primary : palette.mutedForeground}
                />
              </TouchableOpacity>
              {lsKindOpen ? (
                <View
                  style={[
                    styles.dropdownMenu,
                    softShadowStyle(palette, true),
                    {
                      backgroundColor: palette.card,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  {LESSON_KIND_OPTIONS.map((opt) => {
                    const active = lsKind === opt.value;
                    return (
                      <TouchableOpacity
                        key={opt.value}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityLabel={opt.label}
                        onPress={() => {
                          setLsKind(opt.value);
                          setLsKindOpen(false);
                          setLsModalError(null);
                        }}
                        style={[
                          styles.dropdownOption,
                          {
                            backgroundColor: active ? palette.primaryLight : 'transparent',
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownOptionText,
                            {
                              color: active ? palette.primary : palette.foreground,
                              fontFamily: active ? fonts.semibold : fonts.regular,
                            },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {active ? <Check size={16} color={palette.primary} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>

            {(lsKind === 'VIDEO' || lsKind === 'PDF') ? (
              <Card tone="wash">
                <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                  {lsKind === 'VIDEO' ? 'Video file (MP4 / WebM)' : 'PDF handout'}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {lsKind === 'VIDEO'
                    ? 'YouTube links aren’t supported — videos stream through protected watermarked playback.'
                    : 'Protected viewer renders PDF only. Convert PowerPoint slides via Save As → PDF first.'}
                </Text>
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                  {lsMediaLabel ?? 'No file selected yet.'}
                </Text>
                <View style={styles.switchRow}>
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 12, flex: 1 }}>
                    Confirm patient PII & ultrasound scan headers are de-identified
                  </Text>
                  <Switch value={lsDeidentified} onValueChange={setLsDeidentified} />
                </View>
                <AppButton
                  title={uploadingMedia ? 'Uploading…' : `Pick & upload ${lsKind}`}
                  variant="secondary"
                  icon={<FileUp size={15} color={palette.primary} />}
                  loading={uploadingMedia}
                  onPress={() => void pickAndUploadLessonFile()}
                />
              </Card>
            ) : null}

            {(lsKind === 'QUIZ' || lsKind === 'IMAGING') ? (
              <AppInput label="Pass percentage (0–100)" value={lsPassPercent} onChangeText={setLsPassPercent} keyboardType="number-pad" />
            ) : null}

            {lsKind === 'QUIZ' ? (
              <Card tone="wash">
                <View style={styles.switchRow}>
                  <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>
                    Proctored / Timed Exam
                  </Text>
                  <Switch value={lsExamEnabled} onValueChange={setLsExamEnabled} />
                </View>
                {lsExamEnabled ? (
                  <>
                    <AppInput label="Duration (minutes)" value={lsExamDuration} onChangeText={setLsExamDuration} keyboardType="number-pad" />
                    <DateTimeField label="Opens at (optional)" value={lsExamOpens} onChange={setLsExamOpens} optional />
                    <DateTimeField
                      label="Closes at (optional)"
                      value={lsExamCloses}
                      onChange={setLsExamCloses}
                      optional
                      minimumDate={lsExamOpens ? new Date(lsExamOpens) : undefined}
                    />
                    <View style={styles.switchRow}>
                      <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Require camera proctoring</Text>
                      <Switch value={lsExamProctored} onValueChange={setLsExamProctored} />
                    </View>
                    <View style={styles.switchRow}>
                      <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>AI monitoring</Text>
                      <Switch value={lsExamAi} onValueChange={setLsExamAi} />
                    </View>
                    <View style={styles.switchRow}>
                      <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Auto-warn on serious alerts</Text>
                      <Switch value={lsExamAutoWarn} onValueChange={setLsExamAutoWarn} />
                    </View>
                    <AppInput label="Max warnings (0 = no limit)" value={lsExamMaxWarn} onChangeText={setLsExamMaxWarn} keyboardType="number-pad" />
                  </>
                ) : null}
              </Card>
            ) : null}

            {lsKind === 'ASSIGNMENT' ? (
              <>
                <AppInput label="Assignment instructions" value={lsInstructions} onChangeText={setLsInstructions} multiline autoCapitalize="sentences" />
                <AppInput label="Max points" value={lsPoints} onChangeText={setLsPoints} keyboardType="number-pad" />
                <View style={styles.switchRow}>
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Allow Image uploads</Text>
                  <Switch value={lsSubImage} onValueChange={setLsSubImage} />
                </View>
                <View style={styles.switchRow}>
                  <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Allow PDF uploads</Text>
                  <Switch value={lsSubPdf} onValueChange={setLsSubPdf} />
                </View>
              </>
            ) : null}

            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Free preview lesson</Text>
              <Switch value={lsPreview} onValueChange={setLsPreview} />
            </View>
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Learners may skip lesson</Text>
              <Switch value={lsSkippable} onValueChange={setLsSkippable} />
            </View>

            <AppButton title={editingLs ? 'Save lesson' : 'Add lesson'} loading={saving} onPress={() => void saveLesson()} />
          </AppScrollView>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  miniActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lessonCard: { borderWidth: 1, borderRadius: radii.md, padding: 10, gap: 6 },
  lessonTools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  trashRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  dropdownGroup: { gap: 6 },
  fieldLabel: { ...typography.label },
  dropdownTrigger: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dropdownValue: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    flex: 1,
  },
  dropdownMenu: {
    borderWidth: 1,
    borderRadius: radii.md,
    padding: 4,
    gap: 2,
  },
  dropdownOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radii.sm,
  },
  dropdownOptionText: {
    fontSize: 14.5,
    lineHeight: 20,
    flex: 1,
  },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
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
