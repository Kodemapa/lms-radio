import {
  APPLICATION_FIELD_TYPES,
  LIVE_LIMITS,
  type ApplicationFieldType,
  type LiveClassSummary,
  type LiveRegistrationField,
  type LiveRegistrationMode,
} from '@obgyn/types';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { DateTimeField } from '../../components/DateTimeField';
import { SelectField } from '../../components/SelectField';
import { AppButton, AppInput } from '../../components/ui';
import { fonts, radii, spacing, typography, usePalette } from '../../theme/tokens';

/** Same draft model as the desktop form (apps/web/src/components/live/registration-settings.tsx). */
export interface DraftField {
  key: string;
  label: string;
  helpText: string;
  type: ApplicationFieldType;
  /** SELECT choices, one per line. */
  optionsText: string;
  required: boolean;
}

export interface RegistrationDraft {
  mode: LiveRegistrationMode;
  /** Seat limit as typed ('' = unlimited). */
  capacity: string;
  /** ISO time ('' = when the class ends). */
  closesAt: string;
  fields: DraftField[];
}

/** A new stable answer key (the server requires ^[a-z][a-z0-9_]{1,39}$). */
const newKey = () => `q_${Math.random().toString(36).slice(2, 10)}`;

export function draftFrom(existing: LiveClassSummary | null): RegistrationDraft {
  return {
    mode: existing?.registrationMode ?? 'OFF',
    capacity: existing?.registrationCapacity ? String(existing.registrationCapacity) : '',
    closesAt: existing?.registrationClosesAt ?? '',
    fields: (existing?.registrationFields ?? []).map((f) => ({
      key: f.key,
      label: f.label,
      helpText: f.helpText ?? '',
      type: f.type,
      optionsText: f.options.join('\n'),
      required: f.required,
    })),
  };
}

/** The draft as API input (validated by the shared zod schema before saving). */
export function registrationInput(draft: RegistrationDraft): {
  registrationMode: LiveRegistrationMode;
  registrationFields: LiveRegistrationField[];
  registrationCapacity: number | null;
  registrationClosesAt: string | null;
} {
  return {
    registrationMode: draft.mode,
    registrationFields: draft.fields.map((f) => ({
      key: f.key,
      label: f.label.trim(),
      helpText: f.helpText.trim() || null,
      type: f.type,
      options:
        f.type === 'SELECT'
          ? [
              ...new Set(
                f.optionsText
                  .split('\n')
                  .map((o) => o.trim())
                  .filter(Boolean),
              ),
            ]
          : [],
      required: f.required,
    })),
    registrationCapacity: draft.capacity.trim() ? Math.round(Number(draft.capacity)) : null,
    registrationClosesAt: draft.closesAt || null,
  };
}

const MODE_OPTIONS: ReadonlyArray<{ value: LiveRegistrationMode; label: string }> = [
  { value: 'OFF', label: 'Every enrolled learner (no registration)' },
  { value: 'ENROLLED', label: 'Enrolled learners who register' },
  { value: 'OPEN', label: 'Anyone signed in who registers' },
];

const MODE_HINTS: Record<LiveRegistrationMode, string> = {
  OFF: 'All learners enrolled in the course are invited and can join.',
  ENROLLED: 'Enrolled learners fill in a short form first. Only registrants get updates and can join.',
  OPEN: 'Anyone with an account can register, without enrolling in the course, e.g. a public webinar. Share the registration link; the class is also listed on the course page.',
};

const TYPE_LABEL: Record<ApplicationFieldType, string> = {
  TEXT: 'Short answer',
  LONG_TEXT: 'Paragraph',
  NUMBER: 'Number',
  SELECT: 'Choice',
};
const TYPE_OPTIONS = APPLICATION_FIELD_TYPES.map((type) => ({ value: type, label: TYPE_LABEL[type] }));

/** Schedule form → Registration (LMS-13): who may register, seat limit, deadline, questions. */
export function RegistrationSettingsFields({
  value,
  onChange,
}: {
  value: RegistrationDraft;
  onChange: (next: RegistrationDraft) => void;
}) {
  const palette = usePalette();
  const set = (patch: Partial<RegistrationDraft>) => onChange({ ...value, ...patch });
  const setField = (index: number, patch: Partial<DraftField>) =>
    set({ fields: value.fields.map((f, i) => (i === index ? { ...f, ...patch } : f)) });
  const move = (index: number, by: -1 | 1) => {
    const next = [...value.fields];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    set({ fields: next });
  };
  const hint = { color: palette.mutedForeground };

  return (
    <View style={[styles.group, { borderColor: palette.border }]} accessibilityRole="none">
      <Text style={[styles.legend, { color: palette.foreground }]}>Registration</Text>
      <SelectField label="Who can join" value={value.mode} options={MODE_OPTIONS} onSelect={(mode) => set({ mode })} />
      <Text style={[styles.hint, hint]}>{MODE_HINTS[value.mode]}</Text>

      {value.mode !== 'OFF' ? (
        <>
          <AppInput
            label="Seat limit"
            value={value.capacity}
            onChangeText={(capacity) => set({ capacity: capacity.replace(/[^0-9]/g, '') })}
            keyboardType="number-pad"
            placeholder="Unlimited"
            maxLength={String(LIVE_LIMITS.registrationCapacityMax).length}
          />
          <DateTimeField
            label="Registration closes"
            value={value.closesAt}
            optional
            minimumDate={new Date()}
            onChange={(closesAt) => set({ closesAt })}
            helper="Leave empty to keep registration open until the class ends. Indian Standard Time (IST)."
          />

          <View style={{ gap: spacing.xs }}>
            <Text style={[styles.subTitle, { color: palette.foreground }]}>Questions</Text>
            <Text style={[styles.hint, hint]}>
              Learners&apos; name and email come from their account. Add anything else you need, e.g. hospital or training level.
            </Text>
          </View>

          {value.fields.map((f, i) => (
            <View key={f.key} style={[styles.question, { backgroundColor: palette.muted }]}>
              <AppInput label={`Question ${i + 1}`} value={f.label} maxLength={120} autoCapitalize="sentences" onChangeText={(label) => setField(i, { label })} />
              <SelectField label="Answer type" value={f.type} options={TYPE_OPTIONS} onSelect={(type) => setField(i, { type })} />
              {f.type === 'SELECT' ? (
                <AppInput
                  label="Choices"
                  value={f.optionsText}
                  multiline
                  autoCapitalize="sentences"
                  helper="One per line, at least two."
                  onChangeText={(optionsText) => setField(i, { optionsText })}
                />
              ) : null}
              <AppInput
                label="Hint (optional)"
                value={f.helpText}
                maxLength={300}
                autoCapitalize="sentences"
                onChangeText={(helpText) => setField(i, { helpText })}
              />
              <View style={styles.questionFooter}>
                <View style={styles.requiredRow}>
                  <Switch
                    value={f.required}
                    onValueChange={(required) => setField(i, { required })}
                    trackColor={{ true: palette.primary, false: palette.border }}
                    accessibilityLabel={`Question ${i + 1} required`}
                  />
                  <Text style={[styles.requiredText, { color: palette.foreground }]}>Required</Text>
                </View>
                <View style={styles.iconRow}>
                  <IconButton label="Move up" disabled={i === 0} onPress={() => move(i, -1)}>
                    <ArrowUp size={18} color={i === 0 ? palette.border : palette.foreground} />
                  </IconButton>
                  <IconButton label="Move down" disabled={i === value.fields.length - 1} onPress={() => move(i, 1)}>
                    <ArrowDown size={18} color={i === value.fields.length - 1 ? palette.border : palette.foreground} />
                  </IconButton>
                  <IconButton label="Remove question" onPress={() => set({ fields: value.fields.filter((_, j) => j !== i) })}>
                    <Trash2 size={18} color={palette.destructive} />
                  </IconButton>
                </View>
              </View>
            </View>
          ))}

          {value.fields.length < LIVE_LIMITS.registrationFieldsMax ? (
            <AppButton
              title="Add question"
              variant="outline"
              icon={<Plus size={14} color={palette.primary} />}
              onPress={() =>
                set({
                  fields: [...value.fields, { key: newKey(), label: '', helpText: '', type: 'TEXT', optionsText: '', required: false }],
                })
              }
              style={{ alignSelf: 'flex-start' }}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function IconButton({
  label,
  disabled = false,
  onPress,
  children,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  children: React.ReactNode;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={6}
      style={styles.iconButton}
    >
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  group: { borderWidth: 1, borderRadius: radii.lg, padding: spacing.md, gap: spacing.sm },
  legend: { ...typography.subheading },
  subTitle: { fontFamily: fonts.semibold, fontSize: 14 },
  hint: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17 },
  question: { borderRadius: radii.md, padding: spacing.sm, gap: spacing.sm },
  questionFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.xs },
  requiredRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  requiredText: { fontFamily: fonts.medium, fontSize: 14 },
  iconRow: { flexDirection: 'row', gap: 4 },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
