import { LIVE_LIMITS, type LiveQuestion } from '@obgyn/types';
import { Pencil } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { liveApi } from '../../api/endpoints';
import { AppButton } from '../../components/ui';
import { fonts, radii, spacing, usePalette } from '../../theme/tokens';
import { liveErrorMessage } from './liveText';

const T = {
  edit: 'Edit',
  editLabel: 'Edit your message',
  save: 'Save',
  cancel: 'Cancel',
  failed: "Your message couldn't be changed. Try again.",
};

/**
 * A message in the live class Q&A. The person who wrote it (learner or instructor) can edit it
 * until the class ends; the new text reaches everyone through the live state.
 */
export function LiveMessageText({ question, canEdit }: { question: LiveQuestion; canEdit: boolean }) {
  const palette = usePalette();
  /** null: not editing. */
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setDraft(null);
    setError(null);
  };

  const save = async () => {
    const text = (draft ?? '').trim();
    if (!text || saving) return;
    if (text === question.text) return close();
    setSaving(true);
    setError(null);
    try {
      await liveApi.editQuestion(question.id, text);
      close();
    } catch (err) {
      setError(liveErrorMessage(err, T.failed));
    } finally {
      setSaving(false);
    }
  };

  if (draft === null || !canEdit) {
    return (
      <View style={styles.row}>
        <Text style={[styles.text, { color: palette.foreground }]}>{question.text}</Text>
        {question.mine && canEdit ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={T.editLabel}
            hitSlop={8}
            onPress={() => setDraft(question.text)}
            style={styles.edit}
          >
            <Pencil size={13} color={palette.primary} />
            <Text style={[styles.editText, { color: palette.primary }]}>{T.edit}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <TextInput
        value={draft}
        onChangeText={setDraft}
        autoFocus
        multiline
        maxLength={LIVE_LIMITS.questionMax}
        accessibilityLabel={T.editLabel}
        style={[styles.input, { color: palette.foreground, borderColor: palette.border, backgroundColor: palette.card }]}
      />
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: palette.destructive }]}>
          {error}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <AppButton title={T.cancel} variant="ghost" disabled={saving} onPress={close} />
        <AppButton title={T.save} loading={saving} disabled={!draft.trim()} onPress={() => void save()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  text: { flex: 1, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24 },
  editText: { fontFamily: fonts.semibold, fontSize: 12 },
  input: {
    minHeight: 44,
    maxHeight: 140,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.regular,
    fontSize: 14,
  },
  error: { fontFamily: fonts.regular, fontSize: 12 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
});
