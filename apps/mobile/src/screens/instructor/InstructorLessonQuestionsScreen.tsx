import {
  QuestionInputSchema,
  type BankQuestion,
  type InstructorQuestion,
  type QuestionTopic,
} from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { BookOpen, Check, Edit2, Plus, Trash2, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppBackdrop,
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
import { radii, usePalette } from '../../theme/tokens';
import { formatClock } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorLessonQuestions'>;

export function InstructorLessonQuestionsScreen({ route, navigation }: Props) {
  const { lessonId, courseId, lessonTitle, kind } = route.params;
  const palette = usePalette();
  const insets = useSafeAreaInsets();

  const [questions, setQuestions] = useState<InstructorQuestion[]>([]);
  const [topics, setTopics] = useState<QuestionTopic[]>([]);
  const [bank, setBank] = useState<BankQuestion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit / Create modal
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<InstructorQuestion | null>(null);
  const [text, setText] = useState('');
  const [explanation, setExplanation] = useState('');
  const [atSec, setAtSec] = useState('30');
  const [topicId, setTopicId] = useState<string | null>(null);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [options, setOptions] = useState<{ text: string; isCorrect: boolean }[]>([
    { text: '', isCorrect: true },
    { text: '', isCorrect: false },
  ]);
  const [saving, setSaving] = useState(false);

  // Import from bank modal
  const [bankModal, setBankModal] = useState(false);
  const [selectedBankIds, setSelectedBankIds] = useState<Set<string>>(new Set());
  const [bankAtSec, setBankAtSec] = useState('45');

  const load = useCallback(async () => {
    try {
      setError(null);
      navigation.setOptions({ title: `${kind === 'VIDEO' ? 'Checkpoints' : 'Questions'} · ${lessonTitle}` });
      const [qs, ts, bk] = await Promise.all([
        instructorApi.questions(lessonId),
        instructorApi.topics(courseId),
        instructorApi.bank(courseId),
      ]);
      setQuestions(qs);
      setTopics(ts);
      setBank(bk);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load questions.');
    } finally {
      setLoading(false);
    }
  }, [courseId, kind, lessonId, lessonTitle, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setText('');
    setExplanation('');
    setAtSec('30');
    setTopicId(null);
    setAllowMultiple(false);
    setOptions([
      { text: '', isCorrect: true },
      { text: '', isCorrect: false },
    ]);
    setModal(true);
  };

  const openEdit = (q: InstructorQuestion) => {
    setEditing(q);
    setText(q.text);
    setExplanation(q.explanation ?? '');
    setAtSec(q.atSec !== null ? String(q.atSec) : '30');
    setTopicId(q.topicId);
    setAllowMultiple(q.allowMultiple);
    setOptions(q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })));
    setModal(true);
  };

  const saveQuestion = async () => {
    setError(null);
    const parsed = QuestionInputSchema.safeParse({
      atSec: kind === 'VIDEO' ? Number(atSec) || 0 : null,
      topicId,
      text: text.trim(),
      explanation: explanation.trim() || null,
      allowMultiple,
      options: options
        .map((o) => ({ text: o.text.trim(), isCorrect: o.isCorrect }))
        .filter((o) => o.text),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid question.');
      return;
    }
    setSaving(true);
    try {
      const next = editing
        ? await instructorApi.updateQuestion(editing.id, parsed.data)
        : await instructorApi.addQuestion(lessonId, parsed.data);
      setQuestions(next);
      setModal(false);
      setNotice(editing ? 'Question updated.' : 'Question added.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const removeQuestion = (q: InstructorQuestion) => {
    Alert.alert('Delete question?', q.text, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              setQuestions(await instructorApi.deleteQuestion(q.id));
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  const addFromBank = async () => {
    if (selectedBankIds.size === 0) return;
    setSaving(true);
    setError(null);
    try {
      const next = await instructorApi.addQuestionsFromBank(
        lessonId,
        [...selectedBankIds],
        kind === 'VIDEO' ? Number(bankAtSec) || 0 : null,
      );
      setQuestions(next);
      setBankModal(false);
      setSelectedBankIds(new Set());
      setNotice('Added questions from bank.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add from bank.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingView label="Loading questions…" />;

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      <View style={styles.topActions}>
        <AppButton
          title="Add question"
          icon={<Plus size={14} color={palette.primaryForeground} />}
          onPress={openCreate}
          style={{ flex: 1 }}
        />
        <AppButton
          title={`From bank (${bank.length})`}
          variant="outline"
          icon={<BookOpen size={14} color={palette.primary} />}
          onPress={() => {
            setSelectedBankIds(new Set());
            setBankModal(true);
          }}
        />
      </View>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {questions.length === 0 ? (
        <EmptyState
          title="No questions yet"
          subtitle={
            kind === 'VIDEO'
              ? 'Add in-video checkpoint questions that pause playback until answered correctly.'
              : 'Add questions manually or pull them from your course Question Bank.'
          }
        />
      ) : (
        questions.map((q, idx) => (
          <Card key={q.id}>
            <View style={styles.rowBetween}>
              <View style={styles.badges}>
                <Badge label={`Q${idx + 1}`} tone="primary" />
                {q.atSec !== null ? <Badge label={`@ ${formatClock(q.atSec)}`} tone="accent" /> : null}
                {q.allowMultiple ? <Badge label="Multi-select" /> : null}
              </View>
              <View style={styles.badges}>
                <TouchableOpacity onPress={() => openEdit(q)} style={{ padding: 4 }}>
                  <Edit2 size={14} color={palette.primary} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => removeQuestion(q)} style={{ padding: 4 }}>
                  <Trash2 size={14} color={palette.destructive} />
                </TouchableOpacity>
              </View>
            </View>
            <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>{q.text}</Text>
            {q.options.map((o) => (
              <Text
                key={o.id}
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
        ))
      )}

      <Modal visible={modal} animationType="slide" onRequestClose={() => setModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>{editing ? 'Edit question' : 'Add question'}</Text>
            <TouchableOpacity onPress={() => setModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            {kind === 'VIDEO' ? (
              <AppInput label="Checkpoint time (seconds)" value={atSec} onChangeText={setAtSec} keyboardType="number-pad" />
            ) : null}
            <AppInput label="Question *" value={text} onChangeText={setText} multiline autoCapitalize="sentences" />
            <AppInput label="Explanation (optional)" value={explanation} onChangeText={setExplanation} multiline autoCapitalize="sentences" />
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>Allow multiple correct answers</Text>
              <Switch value={allowMultiple} onValueChange={setAllowMultiple} />
            </View>
            {topics.length > 0 ? (
              <>
                <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Topic</Text>
                <View style={styles.chipsWrap}>
                  <TouchableOpacity
                    onPress={() => setTopicId(null)}
                    style={[styles.chip, { backgroundColor: topicId === null ? palette.primary : palette.muted, borderColor: topicId === null ? palette.primary : palette.border }]}
                  >
                    <Text style={{ color: topicId === null ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>None</Text>
                  </TouchableOpacity>
                  {topics.map((t) => (
                    <TouchableOpacity
                      key={t.id}
                      onPress={() => setTopicId(t.id)}
                      style={[styles.chip, { backgroundColor: topicId === t.id ? palette.primary : palette.muted, borderColor: topicId === t.id ? palette.primary : palette.border }]}
                    >
                      <Text style={{ color: topicId === t.id ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>{t.name}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            ) : null}
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Options</Text>
            {options.map((opt, idx) => (
              <View key={idx} style={styles.optRow}>
                <TouchableOpacity
                  onPress={() =>
                    setOptions((prev) =>
                      prev.map((o, i) =>
                        allowMultiple
                          ? i === idx
                            ? { ...o, isCorrect: !o.isCorrect }
                            : o
                          : { ...o, isCorrect: i === idx },
                      ),
                    )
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
                      setOptions((prev) => prev.map((o, i) => (i === idx ? { ...o, text: txt } : o)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    autoCapitalize="sentences"
                  />
                </View>
              </View>
            ))}
            {options.length < 8 ? (
              <AppButton
                title="Add option"
                variant="outline"
                onPress={() => setOptions((prev) => [...prev, { text: '', isCorrect: false }])}
              />
            ) : null}
            <AppButton title="Save question" loading={saving} onPress={() => void saveQuestion()} />
          </AppScrollView>
        </View>
      </Modal>

      <Modal visible={bankModal} animationType="slide" onRequestClose={() => setBankModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>Add from question bank</Text>
            <TouchableOpacity onPress={() => setBankModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            {kind === 'VIDEO' ? (
              <AppInput label="Checkpoint timestamp (seconds)" value={bankAtSec} onChangeText={setBankAtSec} keyboardType="number-pad" />
            ) : null}
            {bank.map((bq) => {
              const selected = selectedBankIds.has(bq.id);
              return (
                <TouchableOpacity
                  key={bq.id}
                  onPress={() =>
                    setSelectedBankIds((prev) => {
                      const next = new Set(prev);
                      if (selected) next.delete(bq.id);
                      else next.add(bq.id);
                      return next;
                    })
                  }
                >
                  <Card tone={selected ? 'wash' : 'default'}>
                    <View style={styles.rowBetween}>
                      <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                        {bq.text}
                      </Text>
                      <Badge label={selected ? 'Selected' : 'Select'} tone={selected ? 'primary' : 'neutral'} />
                    </View>
                  </Card>
                </TouchableOpacity>
              );
            })}
            <AppButton
              title={`Add ${selectedBankIds.size} selected`}
              disabled={selectedBankIds.size === 0}
              loading={saving}
              onPress={() => void addFromBank()}
            />
          </AppScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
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
