import {
  APPLICATION_FIELD_TYPES,
  ApplicationFieldInputSchema,
  type ApplicationField,
  type ApplicationFieldType,
  type StandardApplicationField,
} from '@obgyn/types';
import { ArrowDown, ArrowUp, Edit2, Plus, Trash2, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { adminApi } from '../../api/admin-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  LoadingView,
  Screen,
} from '../../components/ui';
import { radii, usePalette } from '../../theme/tokens';

export function AdminApplicationFieldsScreen() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [std, setStd] = useState<StandardApplicationField[]>([]);
  const [extra, setExtra] = useState<ApplicationField[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Extra field editor modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ApplicationField | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [helpInput, setHelpInput] = useState('');
  const [typeInput, setTypeInput] = useState<ApplicationFieldType>('TEXT');
  const [optionsText, setOptionsText] = useState('');
  const [requiredInput, setRequiredInput] = useState(false);
  const [activeInput, setActiveInput] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const [s, e] = await Promise.all([adminApi.standardFields(), adminApi.extraFields()]);
      setStd(s);
      setExtra(e);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load form fields.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const toggleStandard = async (
    field: StandardApplicationField,
    patch: Partial<{ required: boolean; hidden: boolean }>,
  ) => {
    try {
      setError(null);
      const updated = await adminApi.updateStandardField(field.key, {
        label: field.label,
        helpText: field.helpText,
        required: patch.required ?? field.required,
        hidden: patch.hidden ?? field.hidden,
      });
      setStd(updated);
      setNotice(`Updated built-in field "${field.key}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const openCreate = () => {
    setEditing(null);
    setKeyInput('');
    setLabelInput('');
    setHelpInput('');
    setTypeInput('TEXT');
    setOptionsText('');
    setRequiredInput(false);
    setActiveInput(true);
    setModalOpen(true);
  };

  const openEdit = (field: ApplicationField) => {
    setEditing(field);
    setKeyInput(field.key);
    setLabelInput(field.label);
    setHelpInput(field.helpText ?? '');
    setTypeInput(field.type);
    setOptionsText(field.options.join(', '));
    setRequiredInput(field.required);
    setActiveInput(field.active);
    setModalOpen(true);
  };

  const saveExtra = async () => {
    setError(null);
    const opts =
      typeInput === 'SELECT'
        ? optionsText
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean)
        : [];
    const parsed = ApplicationFieldInputSchema.safeParse({
      key: keyInput.trim(),
      label: labelInput.trim(),
      labelHi: null,
      helpText: helpInput.trim() || null,
      type: typeInput,
      options: opts,
      required: requiredInput,
      active: activeInput,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid field configuration.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await adminApi.updateExtraField(editing.id, parsed.data);
        setNotice(`Updated question "${parsed.data.label}".`);
      } else {
        await adminApi.createExtraField(parsed.data);
        setNotice(`Added question "${parsed.data.label}".`);
      }
      setModalOpen(false);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const moveExtra = async (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= extra.length) return;
    const next = [...extra];
    const [moved] = next.splice(idx, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    setExtra(next);
    try {
      setExtra(await adminApi.reorderExtraFields(next.map((f) => f.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reorder failed.');
      await load(true);
    }
  };

  const removeExtra = (field: ApplicationField) => {
    Alert.alert('Remove question?', `Remove "${field.label}" from new applications?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await adminApi.deleteExtraField(field.id);
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  if (loading && std.length === 0) return <LoadingView label="Loading form fields…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Built-in questions</Text>
      {std.map((f) => (
        <Card key={f.key}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                {f.label ?? f.key}
              </Text>
              {f.helpText ? (
                <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{f.helpText}</Text>
              ) : null}
            </View>
            <Badge label={f.hidden ? 'HIDDEN' : f.required ? 'REQUIRED' : 'OPTIONAL'} />
          </View>
          <View style={styles.switchRow}>
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Required</Text>
            <Switch
              value={f.required}
              onValueChange={(v) => void toggleStandard(f, { required: v })}
            />
          </View>
          <View style={styles.switchRow}>
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Visible on form</Text>
            <Switch
              value={!f.hidden}
              onValueChange={(v) => void toggleStandard(f, { hidden: !v })}
            />
          </View>
        </Card>
      ))}

      <View style={styles.topRow}>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Extra questions</Text>
        <AppButton
          title="Add question"
          icon={<Plus size={15} color={palette.primaryForeground} />}
          onPress={openCreate}
        />
      </View>

      {extra.map((f, idx) => (
        <Card key={f.id}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>
                {f.label}
              </Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                key: {f.key} · {f.type}
              </Text>
            </View>
            <Badge label={f.active ? (f.required ? 'REQUIRED' : 'ACTIVE') : 'INACTIVE'} />
          </View>
          <View style={styles.actionsRow}>
            <TouchableOpacity
              disabled={idx === 0}
              onPress={() => void moveExtra(idx, -1)}
              style={[styles.iconBtn, { borderColor: palette.border, opacity: idx === 0 ? 0.35 : 1 }]}
            >
              <ArrowUp size={15} color={palette.foreground} />
            </TouchableOpacity>
            <TouchableOpacity
              disabled={idx === extra.length - 1}
              onPress={() => void moveExtra(idx, 1)}
              style={[
                styles.iconBtn,
                { borderColor: palette.border, opacity: idx === extra.length - 1 ? 0.35 : 1 },
              ]}
            >
              <ArrowDown size={15} color={palette.foreground} />
            </TouchableOpacity>
            <AppButton
              title="Edit"
              variant="outline"
              icon={<Edit2 size={14} color={palette.primary} />}
              onPress={() => openEdit(f)}
              style={{ flex: 1 }}
            />
            <TouchableOpacity
              onPress={() => removeExtra(f)}
              style={[styles.iconBtn, { borderColor: palette.destructive }]}
            >
              <Trash2 size={15} color={palette.destructive} />
            </TouchableOpacity>
          </View>
        </Card>
      ))}

      <Modal visible={modalOpen} animationType="slide" onRequestClose={() => setModalOpen(false)}>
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
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>
              {editing ? 'Edit question' : 'Add extra question'}
            </Text>
            <TouchableOpacity onPress={() => setModalOpen(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            {!editing ? (
              <AppInput
                label="Key (lowercase letters, numbers, _) *"
                value={keyInput}
                onChangeText={setKeyInput}
                placeholder="hospital_affiliation"
              />
            ) : null}
            <AppInput
              label="Label *"
              value={labelInput}
              onChangeText={setLabelInput}
              autoCapitalize="sentences"
            />
            <AppInput
              label="Help text (optional)"
              value={helpInput}
              onChangeText={setHelpInput}
              autoCapitalize="sentences"
            />
            <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Type</Text>
            <View style={styles.typeWrap}>
              {APPLICATION_FIELD_TYPES.map((t) => {
                const active = typeInput === t;
                return (
                  <TouchableOpacity
                    key={t}
                    onPress={() => setTypeInput(t)}
                    style={[
                      styles.typeChip,
                      {
                        backgroundColor: active ? palette.primary : palette.muted,
                        borderColor: active ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: active ? palette.primaryForeground : palette.foreground,
                        fontSize: 12,
                        fontFamily: 'Inter_600SemiBold',
                      }}
                    >
                      {t}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {typeInput === 'SELECT' ? (
              <AppInput
                label="Options (comma-separated, min 2) *"
                value={optionsText}
                onChangeText={setOptionsText}
                placeholder="Option A, Option B"
                autoCapitalize="sentences"
              />
            ) : null}
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>Required</Text>
              <Switch value={requiredInput} onValueChange={setRequiredInput} />
            </View>
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>Active</Text>
              <Switch value={activeInput} onValueChange={setActiveInput} />
            </View>
            <AppButton title={editing ? 'Save question' : 'Create question'} loading={saving} onPress={saveExtra} />
          </AppScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 2 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  typeWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
});
