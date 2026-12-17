import { type LiveRegistrationInfo } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { liveApi } from '../../api/endpoints';
import {
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  LoadingView,
  Screen,
} from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'LiveRegistration'>;

function blockMessage(block: LiveRegistrationInfo['block']): string | null {
  switch (block) {
    case 'NOT_REQUIRED':
      return 'Registration is not required for this class.';
    case 'NOT_ENROLLED':
      return 'Enroll in this course to register for this session.';
    case 'CLASS_CLOSED':
      return 'This class has ended or been cancelled.';
    case 'REGISTRATION_CLOSED':
      return 'Registration has closed for this session.';
    case 'FULL':
      return 'This live session has reached capacity.';
    default:
      return null;
  }
}

export function LiveRegistrationScreen({ route, navigation }: Props) {
  const { liveClassId } = route.params;
  const palette = usePalette();
  const [info, setInfo] = useState<LiveRegistrationInfo | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (keepContent = false) => {
    // Swapping in the loading view would reset the scroll position.
    if (!keepContent) setLoading(true);
    setError(null);
    try {
      const data = await liveApi.registrationInfo(liveClassId);
      setInfo(data);
      navigation.setOptions({ title: data.liveClass.title });
      const initial: Record<string, string> = {};
      if (data.registration) {
        for (const [k, v] of Object.entries(data.registration.answers)) {
          initial[k] = String(v);
        }
      }
      setAnswers(initial);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load registration form.');
    } finally {
      setLoading(false);
    }
  }, [liveClassId, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async () => {
    if (!info) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const payload: Record<string, string | number> = {};
      for (const field of info.fields) {
        const raw = (answers[field.key] ?? '').trim();
        if (field.required && !raw) {
          setError(`Please fill in "${field.label}".`);
          setSaving(false);
          return;
        }
        if (raw) {
          payload[field.key] = field.type === 'NUMBER' ? Number(raw) : raw;
        }
      }
      const updated = await liveApi.register(liveClassId, payload);
      setInfo(updated);
      setNotice('Registration saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save registration.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await liveApi.unregister(liveClassId);
      await load(true);
      setNotice('Registration cancelled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel registration.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <LoadingView label="Loading registration details..." />;
  }

  if (!info) {
    return (
      <Screen>
        <Banner message={error ?? 'Registration unavailable.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  const blockReason = blockMessage(info.block);

  return (
    <Screen>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}
      {blockReason ? <Banner message={blockReason} tone="primary" /> : null}

      <Card>
        <Text style={[styles.title, { color: palette.foreground }]}>{info.liveClass.title}</Text>
        <Text style={[styles.meta, { color: palette.mutedForeground }]}>
          {formatDateTime(info.liveClass.startsAt)} · {info.liveClass.durationMin} min
        </Text>
        <View style={styles.badgeRow}>
          {info.registration ? <Badge label="Registered" tone="success" /> : null}
          {info.seatsLeft !== null ? (
            <Badge label={`${info.seatsLeft} seats left`} tone="primary" />
          ) : null}
        </View>
      </Card>

      {info.block === null ? (
        <Card>
          {info.fields.length === 0 ? (
            <Text style={[styles.meta, { color: palette.mutedForeground }]}>
              Confirm below to reserve your seat for this live session.
            </Text>
          ) : (
            info.fields.map((field) =>
              field.type === 'SELECT' ? (
                <View key={field.key} style={{ gap: spacing.xs }}>
                  <Text style={[styles.fieldLabel, { color: palette.foreground }]}>
                    {field.label}
                    {field.required ? ' *' : ''}
                  </Text>
                  {field.helpText ? (
                    <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                      {field.helpText}
                    </Text>
                  ) : null}
                  <View style={{ gap: spacing.xs }}>
                    {field.options.map((opt) => {
                      const selected = answers[field.key] === opt;
                      return (
                        <TouchableOpacity
                          key={opt}
                          onPress={() => setAnswers((prev) => ({ ...prev, [field.key]: opt }))}
                          style={[
                            styles.selectOption,
                            {
                              borderColor: selected ? palette.primary : palette.border,
                              backgroundColor: selected ? palette.primaryLight : palette.muted,
                            },
                          ]}
                        >
                          <Text style={[styles.selectText, { color: palette.foreground }]}>
                            {opt}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ) : (
                <AppInput
                  key={field.key}
                  label={`${field.label}${field.required ? ' *' : ''}`}
                  value={answers[field.key] ?? ''}
                  onChangeText={(val) => setAnswers((prev) => ({ ...prev, [field.key]: val }))}
                  placeholder={field.helpText ?? ''}
                  multiline={field.type === 'LONG_TEXT'}
                  keyboardType={field.type === 'NUMBER' ? 'numeric' : 'default'}
                />
              ),
            )
          )}

          <AppButton
            title={info.registration ? 'Update Registration' : 'Confirm Registration'}
            loading={saving}
            onPress={() => void handleSave()}
          />
          {info.registration ? (
            <AppButton
              title="Cancel Registration"
              variant="destructive"
              loading={saving}
              onPress={() => void handleCancel()}
            />
          ) : null}
        </Card>
      ) : null}

      {info.registration || info.liveClass.registrationMode === 'OFF' ? (
        <AppButton
          title="Go to Classroom"
          variant="secondary"
          onPress={() =>
            navigation.navigate('LiveClassroom', {
              liveClassId,
              title: info.liveClass.title,
            })
          }
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 13,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  fieldLabel: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  selectOption: {
    padding: spacing.md,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  selectText: {
    fontFamily: 'Inter_400Regular', fontSize: 14,
  },
});
