import {
  BankQuestionSaveSchema,
  EntranceSettingsSchema,
  canEditCourse,
  parseQuestionBank,
  type BankQuestion,
  type EntranceSettings,
  type InstructorCourse,
  type QuestionTopic,
} from '@obgyn/types';
import { Check, Edit2, FileText, FolderPlus, Plus, Trash2, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi } from '../../../api/instructor-endpoints';
import { AppScrollView } from '../../../components/AppScrollView';
import { AppBackdrop, AppButton, AppInput, Badge, Banner, Card } from '../../../components/ui';
import { radii, usePalette } from '../../../theme/tokens';

export function BankTab({
  course,
  locked,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const editable = canEditCourse(course.myRole) && !locked;

  const [topics, setTopics] = useState<QuestionTopic[]>([]);
  const [bank, setBank] = useState<BankQuestion[]>([]);
  const [topicFilter, setTopicFilter] = useState<string | 'ALL' | 'NONE'>('ALL');
  const [search, setSearch] = useState('');
  const [topicName, setTopicName] = useState('');

  // Question modal
  const [qModal, setQModal] = useState(false);
  const [editingQ, setEditingQ] = useState<BankQuestion | null>(null);
  const [qText, setQText] = useState('');
  const [qExp, setQExp] = useState('');
  const [qTopicId, setQTopicId] = useState<string | null>(null);
  const [qOptions, setQOptions] = useState<{ text: string; isCorrect: boolean }[]>([
    { text: '', isCorrect: true },
    { text: '', isCorrect: false },
  ]);

  // Bulk Paste modal
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [t, b] = await Promise.all([instructorApi.topics(course.id), instructorApi.bank(course.id)]);
      setTopics(t);
      setBank(b);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to load question bank.');
    }
  }, [course.id, onError]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredBank = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bank.filter((item) => {
      if (topicFilter === 'NONE' && item.topicId !== null) return false;
      if (topicFilter !== 'ALL' && topicFilter !== 'NONE' && item.topicId !== topicFilter) return false;
      if (q && !item.text.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [bank, search, topicFilter]);

  const addTopic = async () => {
    if (!topicName.trim()) return;
    onError(null);
    try {
      setTopics(await instructorApi.createTopic(course.id, { name: topicName.trim(), description: null }));
      setTopicName('');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to add topic.');
    }
  };

  const deleteTopic = async (t: QuestionTopic) => {
    try {
      setTopics(await instructorApi.deleteTopic(t.id));
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to delete topic.');
    }
  };

  const openAddQ = () => {
    setEditingQ(null);
    setQText('');
    setQExp('');
    setQTopicId(null);
    setQOptions([
      { text: '', isCorrect: true },
      { text: '', isCorrect: false },
    ]);
    setQModal(true);
  };

  const openEditQ = (q: BankQuestion) => {
    setEditingQ(q);
    setQText(q.text);
    setQExp(q.explanation ?? '');
    setQTopicId(q.topicId);
    setQOptions(q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })));
    setQModal(true);
  };

  const saveQuestion = async () => {
    onError(null);
    const parsed = BankQuestionSaveSchema.safeParse({
      topicId: qTopicId,
      text: qText.trim(),
      explanation: qExp.trim() || null,
      options: qOptions.map((o) => ({ text: o.text.trim(), isCorrect: o.isCorrect })).filter((o) => o.text),
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Invalid question.');
      return;
    }
    setSaving(true);
    try {
      const updated = editingQ
        ? await instructorApi.updateBankQuestion(editingQ.id, parsed.data)
        : await instructorApi.createBankQuestion(course.id, parsed.data);
      setBank(updated);
      setQModal(false);
      onNotice(editingQ ? 'Question updated.' : 'Question added to bank.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const importPaste = async () => {
    onError(null);
    const parsed = parseQuestionBank(bulkText);
    if (parsed.errors.length > 0) {
      onError(`Line ${parsed.errors[0]!.line}: ${parsed.errors[0]!.message}`);
      return;
    }
    if (parsed.questions.length === 0) {
      onError('No valid questions found.');
      return;
    }
    setSaving(true);
    try {
      setBank(await instructorApi.importBank(course.id, parsed.questions));
      setTopics(await instructorApi.topics(course.id));
      setBulkModal(false);
      setBulkText('');
      onNotice(`Imported ${parsed.questions.length} questions.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setSaving(false);
    }
  };

  const deleteBankQ = (q: BankQuestion) => {
    Alert.alert('Delete bank question?', q.text, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              setBank(await instructorApi.deleteBankQuestion(q.id));
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <Text style={[styles.heading, { color: palette.foreground }]}>Question topics ({topics.length})</Text>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          Topics drive the strengths and weaknesses in student reports.
        </Text>
        <View style={styles.chipsWrap}>
          {topics.map((t) => (
            <View key={t.id} style={[styles.topicTag, { backgroundColor: palette.muted, borderColor: palette.border }]}>
              <Text style={{ color: palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                {t.name} ({t.bankCount})
              </Text>
              {editable && t.bankCount === 0 && t.lessonCount === 0 ? (
                <TouchableOpacity onPress={() => void deleteTopic(t)}>
                  <X size={13} color={palette.destructive} />
                </TouchableOpacity>
              ) : null}
            </View>
          ))}
        </View>
        {editable ? (
          <View style={styles.addRow}>
            <View style={{ flex: 1 }}>
              <AppInput label="" value={topicName} onChangeText={setTopicName} placeholder="New topic name…" autoCapitalize="sentences" />
            </View>
            <AppButton
              title="Add"
              variant="secondary"
              icon={<FolderPlus size={14} color={palette.primary} />}
              onPress={() => void addTopic()}
            />
          </View>
        ) : null}
      </Card>

      <View style={styles.rowBetween}>
        <Text style={[styles.heading, { color: palette.foreground }]}>
          Question bank ({filteredBank.length})
        </Text>
        {editable ? (
          <View style={styles.miniActions}>
            <AppButton
              title="Import"
              variant="outline"
              icon={<FileText size={14} color={palette.primary} />}
              onPress={() => setBulkModal(true)}
            />
            <AppButton
              title="Add Q"
              icon={<Plus size={14} color={palette.primaryForeground} />}
              onPress={openAddQ}
            />
          </View>
        ) : null}
      </View>

      <AppInput label="" value={search} onChangeText={setSearch} placeholder="Search questions…" />

      <View style={styles.chipsWrap}>
        <TouchableOpacity
          onPress={() => setTopicFilter('ALL')}
          style={[styles.chip, { backgroundColor: topicFilter === 'ALL' ? palette.primary : palette.card, borderColor: topicFilter === 'ALL' ? palette.primary : palette.border }]}
        >
          <Text style={{ color: topicFilter === 'ALL' ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
            All topics
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setTopicFilter('NONE')}
          style={[styles.chip, { backgroundColor: topicFilter === 'NONE' ? palette.primary : palette.card, borderColor: topicFilter === 'NONE' ? palette.primary : palette.border }]}
        >
          <Text style={{ color: topicFilter === 'NONE' ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
            No topic
          </Text>
        </TouchableOpacity>
        {topics.map((t) => (
          <TouchableOpacity
            key={t.id}
            onPress={() => setTopicFilter(t.id)}
            style={[styles.chip, { backgroundColor: topicFilter === t.id ? palette.primary : palette.card, borderColor: topicFilter === t.id ? palette.primary : palette.border }]}
          >
            <Text style={{ color: topicFilter === t.id ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              {t.name}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {filteredBank.map((q) => (
        <Card key={q.id}>
          <View style={styles.rowBetween}>
            <View style={styles.miniActions}>
              {q.topic ? <Badge label={q.topic} tone="primary" /> : null}
              <Badge label={`Used ${q.usedCount}×`} />
            </View>
            {editable ? (
              <View style={styles.miniActions}>
                <TouchableOpacity onPress={() => openEditQ(q)} style={{ padding: 4 }}>
                  <Edit2 size={14} color={palette.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => deleteBankQ(q)} style={{ padding: 4 }}>
                  <Trash2 size={14} color={palette.destructive} />
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
          <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>{q.text}</Text>
          {q.options.map((o, i) => (
            <Text
              key={i}
              style={{
                color: o.isCorrect ? palette.success : palette.mutedForeground,
                fontSize: 12,
                fontFamily: o.isCorrect  ? 'Inter_600SemiBold' : 'Inter_400Regular',
              }}
            >
              {o.isCorrect ? '✓ ' : '• '}
              {o.text}
            </Text>
          ))}
        </Card>
      ))}

      <Modal visible={qModal} animationType="slide" onRequestClose={() => setQModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>{editingQ ? 'Edit bank question' : 'Add bank question'}</Text>
            <TouchableOpacity onPress={() => setQModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <AppInput label="Question *" value={qText} onChangeText={setQText} multiline autoCapitalize="sentences" />
            <AppInput label="Explanation (optional)" value={qExp} onChangeText={setQExp} multiline autoCapitalize="sentences" />
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Topic</Text>
            <View style={styles.chipsWrap}>
              <TouchableOpacity
                onPress={() => setQTopicId(null)}
                style={[styles.chip, { backgroundColor: qTopicId === null ? palette.primary : palette.muted, borderColor: qTopicId === null ? palette.primary : palette.border }]}
              >
                <Text style={{ color: qTopicId === null ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>No topic</Text>
              </TouchableOpacity>
              {topics.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setQTopicId(t.id)}
                  style={[styles.chip, { backgroundColor: qTopicId === t.id ? palette.primary : palette.muted, borderColor: qTopicId === t.id ? palette.primary : palette.border }]}
                >
                  <Text style={{ color: qTopicId === t.id ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{t.name}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Options</Text>
            {qOptions.map((opt, idx) => (
              <View key={idx} style={styles.optRow}>
                <TouchableOpacity
                  onPress={() =>
                    setQOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, isCorrect: !o.isCorrect } : o)))
                  }
                  style={[
                    styles.checkBox,
                    {
                      backgroundColor: opt.isCorrect ? palette.success : palette.card,
                      borderColor: opt.isCorrect ? palette.success : palette.border,
                    },
                  ]}
                >
                  <Check size={14} color={opt.isCorrect ? '#ffffff' : palette.mutedForeground} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <AppInput
                    label=""
                    value={opt.text}
                    onChangeText={(txt) =>
                      setQOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, text: txt } : o)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    autoCapitalize="sentences"
                  />
                </View>
              </View>
            ))}
            {qOptions.length < 8 ? (
              <AppButton
                title="Add option"
                variant="outline"
                onPress={() => setQOptions((prev) => [...prev, { text: '', isCorrect: false }])}
              />
            ) : null}
            <AppButton title="Save question" loading={saving} onPress={() => void saveQuestion()} />
          </AppScrollView>
        </View>
      </Modal>

      <Modal visible={bulkModal} animationType="slide" onRequestClose={() => setBulkModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Import questions</Text>
            <TouchableOpacity onPress={() => setBulkModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
              Paste questions in marked format. Lines starting with # set the topic below them.
            </Text>
            <AppInput
              label="Questions text *"
              value={bulkText}
              onChangeText={setBulkText}
              multiline
              placeholder={'# Module 1\nQ: Main job of placenta?\n* Gas & nutrient exchange\n- Fluid production'}
              autoCapitalize="sentences"
            />
            <AppButton title="Import questions" loading={saving} onPress={() => void importPaste()} />
          </AppScrollView>
        </View>
      </Modal>
    </View>
  );
}

export function EntranceTab({
  course,
  locked,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const editable = canEditCourse(course.myRole) && !locked;

  const [topics, setTopics] = useState<QuestionTopic[]>([]);
  const [poolSize, setPoolSize] = useState(0);
  const [entEnabled, setEntEnabled] = useState(false);
  const [entCount, setEntCount] = useState('10');
  const [entPass, setEntPass] = useState('70');
  const [entMax, setEntMax] = useState('3');
  const [entTopicId, setEntTopicId] = useState<string | null>(null);
  const [savingEnt, setSavingEnt] = useState(false);

  useEffect(() => {
    void Promise.all([instructorApi.topics(course.id), instructorApi.entrance(course.id)])
      .then(([ts, e]) => {
        setTopics(ts);
        setPoolSize(e.poolSize);
        setEntEnabled(e.enabled);
        setEntCount(String(e.questionCount));
        setEntPass(String(e.passPercent));
        setEntMax(e.maxAttempts !== null ? String(e.maxAttempts) : '');
        setEntTopicId(e.topicId);
      })
      .catch((err) => onError(err instanceof Error ? err.message : 'Unable to load entrance settings.'));
  }, [course.id, onError]);

  const saveEntrance = async () => {
    onError(null);
    onNotice(null);
    const parsed = EntranceSettingsSchema.safeParse({
      enabled: entEnabled,
      questionCount: Number(entCount) || 10,
      passPercent: Number(entPass) || 70,
      maxAttempts: entMax.trim() === '' ? null : Number(entMax) || 1,
      topicId: entTopicId,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Invalid entrance test settings.');
      return;
    }
    setSavingEnt(true);
    try {
      const saved: EntranceSettings & { poolSize: number } = await instructorApi.saveEntrance(
        course.id,
        parsed.data,
      );
      setPoolSize(saved.poolSize);
      onNotice('Entrance test settings saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save entrance settings.');
    } finally {
      setSavingEnt(false);
    }
  };

  return (
    <Card tone="wash">
      <View style={styles.rowBetween}>
        <Text style={[styles.heading, { color: palette.foreground }]}>Entrance test</Text>
        <Badge label={`${poolSize} Qs in pool`} tone="primary" />
      </View>
      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
        Learners must pass this test before enrolling. Instructors and admins skip the test.
      </Text>
      <View style={styles.switchRow}>
        <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>
          Require an entrance test
        </Text>
        <Switch value={entEnabled} onValueChange={setEntEnabled} disabled={!editable} />
      </View>
      {entEnabled ? (
        <>
          <AppInput label="Questions per attempt" value={entCount} onChangeText={setEntCount} keyboardType="number-pad" />
          <AppInput label="Pass mark (%)" value={entPass} onChangeText={setEntPass} keyboardType="number-pad" />
          <AppInput label="Attempts allowed (blank = unlimited)" value={entMax} onChangeText={setEntMax} keyboardType="number-pad" />
          <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Draw questions from</Text>
          <View style={styles.chipsWrap}>
            <TouchableOpacity
              disabled={!editable}
              onPress={() => setEntTopicId(null)}
              style={[styles.chip, { backgroundColor: entTopicId === null ? palette.primary : palette.card, borderColor: entTopicId === null ? palette.primary : palette.border }]}
            >
              <Text style={{ color: entTopicId === null ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                The whole bank
              </Text>
            </TouchableOpacity>
            {topics.map((t) => (
              <TouchableOpacity
                key={t.id}
                disabled={!editable}
                onPress={() => setEntTopicId(t.id)}
                style={[styles.chip, { backgroundColor: entTopicId === t.id ? palette.primary : palette.card, borderColor: entTopicId === t.id ? palette.primary : palette.border }]}
              >
                <Text style={{ color: entTopicId === t.id ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                  {t.name} ({t.bankCount})
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {poolSize < (Number(entCount) || 10) ? (
            <Banner
              tone="primary"
              message="The selected pool has fewer questions than an attempt asks for."
            />
          ) : null}
        </>
      ) : null}
      {editable ? (
        <AppButton title="Save entrance test" loading={savingEnt} onPress={() => void saveEntrance()} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  miniActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
  topicTag: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 10, paddingVertical: 5 },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkBox: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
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
