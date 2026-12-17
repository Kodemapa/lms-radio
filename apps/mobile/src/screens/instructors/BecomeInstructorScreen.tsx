import {
  InstructorApplicationInputSchema,
  missingStandardAnswers,
  type ApplicationField,
  type InstructorApplication,
  type StandardApplicationField,
  type StandardApplicationFieldKey,
} from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { CheckCircle2, Clock, ShieldAlert } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { applicationsApi } from '../../api/endpoints';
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
import { radii, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

const STANDARD_DEFAULTS: Record<StandardApplicationFieldKey, { label: string; helpText?: string }> = {
  headline: { label: 'Clinical / academic title', helpText: 'e.g. Lead Fetal Medicine Consultant' },
  qualifications: { label: 'Qualifications & degrees', helpText: 'e.g. MD Radiology, Fellowship in Fetal Medicine' },
  experienceYears: { label: 'Years of teaching / clinical experience', helpText: 'Decimals like 1.5 are accepted' },
  registrationNumber: { label: 'Medical Council registration number', helpText: 'Optional unless required by your specialty' },
  bio: { label: 'Teaching biography (min 50 characters)', helpText: 'Share your clinical background and topics you would teach.' },
};

type Props = NativeStackScreenProps<AppStackParamList, 'BecomeInstructor'>;

export function BecomeInstructorScreen({ navigation }: Props) {
  const palette = usePalette();
  const [existing, setExisting] = useState<InstructorApplication | null>(null);
  const [standardFields, setStandardFields] = useState<StandardApplicationField[]>([]);
  const [extraFields, setExtraFields] = useState<ApplicationField[]>([]);

  const [headline, setHeadline] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [experienceYears, setExperienceYears] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [bio, setBio] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [mine, std, extra] = await Promise.all([
        applicationsApi.mine(),
        applicationsApi.standardFields(),
        applicationsApi.fields(),
      ]);
      setExisting(mine);
      setStandardFields(std);
      setExtraFields(extra);
      if (mine) {
        setHeadline(mine.headline);
        setQualifications(mine.qualifications);
        setExperienceYears(mine.experienceYears !== null ? String(mine.experienceYears) : '');
        setRegistrationNumber(mine.registrationNumber ?? '');
        setBio(mine.bio);
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(mine.answers ?? {})) {
          mapped[k] = String(v);
        }
        setAnswers(mapped);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load instructor application form.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    setError(null);
    setNotice(null);
    const parsedExp = experienceYears.trim() === '' ? null : Number(experienceYears.trim());
    if (parsedExp !== null && Number.isNaN(parsedExp)) {
      setError('Enter a valid number for years of experience.');
      return;
    }

    const answerPayload: Record<string, string | number> = {};
    for (const f of extraFields) {
      const raw = (answers[f.key] ?? '').trim();
      if (!raw) {
        if (f.required) {
          setError(`Please answer "${f.label}".`);
          return;
        }
        continue;
      }
      if (f.type === 'NUMBER') {
        const num = Number(raw);
        if (Number.isNaN(num)) {
          setError(`"${f.label}" must be a number.`);
          return;
        }
        answerPayload[f.key] = num;
      } else {
        answerPayload[f.key] = raw;
      }
    }

    const candidate = {
      headline: headline.trim(),
      qualifications: qualifications.trim(),
      experienceYears: parsedExp,
      registrationNumber: registrationNumber.trim() || null,
      bio: bio.trim(),
      answers: answerPayload,
    };

    const missing = missingStandardAnswers(standardFields, candidate);
    const firstMissingKey = Object.keys(missing)[0] as StandardApplicationFieldKey | undefined;
    if (firstMissingKey) {
      const fieldMeta = standardFields.find((f) => f.key === firstMissingKey);
      setError(`Please complete "${fieldMeta?.label ?? STANDARD_DEFAULTS[firstMissingKey].label}".`);
      return;
    }

    const parsed = InstructorApplicationInputSchema.safeParse(candidate);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check the form details.');
      return;
    }

    setSaving(true);
    try {
      const saved = await applicationsApi.apply(parsed.data);
      setExisting(saved);
      setNotice('Your instructor application was submitted for academic review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit application.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingView label="Loading instructor application…" />;

  const statusLocked = existing?.status === 'PENDING' || existing?.status === 'APPROVED';

  return (
    <Screen>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {existing ? (
        <Card tone="wash">
          <View style={styles.statusRow}>
            {existing.status === 'APPROVED' ? (
              <CheckCircle2 size={20} color={palette.success} />
            ) : existing.status === 'PENDING' ? (
              <Clock size={20} color={palette.primary} />
            ) : (
              <ShieldAlert size={20} color={palette.destructive} />
            )}
            <Badge
              label={`Application ${existing.status}`}
              tone={
                existing.status === 'APPROVED'
                  ? 'success'
                  : existing.status === 'PENDING'
                    ? 'primary'
                    : 'destructive'
              }
            />
          </View>
          <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Submitted {formatDateTime(existing.createdAt)}
          </Text>
          {existing.reviewNote ? (
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
              Review note: {existing.reviewNote}
            </Text>
          ) : null}
          {existing.status === 'APPROVED' ? (
            <>
              <Banner
                tone="success"
                message="Your faculty account is approved! You can open Instructor Studio right here or on the web/desktop portal."
              />
              <AppButton
                title="Open Instructor Studio"
                onPress={() => navigation.navigate('InstructorHome')}
              />
            </>
          ) : existing.status === 'PENDING' ? (
            <Banner
              tone="primary"
              message="Our academic team is reviewing your credentials. We will notify you once verified."
            />
          ) : (
            <Banner
              tone="destructive"
              message="Your previous submission was not approved yet. Update your details below and re-apply."
            />
          )}
        </Card>
      ) : null}

      {!statusLocked ? (
        <Card>
          <Text style={[styles.heading, { color: palette.foreground }]}>
            Teach fetal medicine & radiology
          </Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
            Apply to publish structured fetal ultrasound courses, live masterclasses, and imaging cases.
          </Text>

          {standardFields
            .filter((f) => !f.hidden)
            .map((field) => {
              const def = STANDARD_DEFAULTS[field.key];
              const label = `${field.label ?? def.label}${field.required ? ' *' : ''}`;
              const helper = field.helpText ?? def.helpText;

              if (field.key === 'headline') {
                return (
                  <AppInput
                    key={field.key}
                    label={label}
                    value={headline}
                    onChangeText={setHeadline}
                    helper={helper}
                    autoCapitalize="sentences"
                  />
                );
              }
              if (field.key === 'qualifications') {
                return (
                  <AppInput
                    key={field.key}
                    label={label}
                    value={qualifications}
                    onChangeText={setQualifications}
                    helper={helper}
                    autoCapitalize="sentences"
                  />
                );
              }
              if (field.key === 'experienceYears') {
                return (
                  <AppInput
                    key={field.key}
                    label={label}
                    value={experienceYears}
                    onChangeText={setExperienceYears}
                    helper={helper}
                    keyboardType="decimal-pad"
                  />
                );
              }
              if (field.key === 'registrationNumber') {
                return (
                  <AppInput
                    key={field.key}
                    label={label}
                    value={registrationNumber}
                    onChangeText={setRegistrationNumber}
                    helper={helper}
                    autoCapitalize="characters"
                  />
                );
              }
              return (
                <AppInput
                  key={field.key}
                  label={label}
                  value={bio}
                  onChangeText={setBio}
                  helper={helper}
                  multiline
                  autoCapitalize="sentences"
                />
              );
            })}

          {extraFields.map((field) => {
            const label = `${field.label}${field.required ? ' *' : ''}`;
            const val = answers[field.key] ?? '';
            if (field.type === 'SELECT') {
              return (
                <View key={field.key} style={{ gap: 6 }}>
                  <Text style={[styles.label, { color: palette.foreground }]}>{label}</Text>
                  <View style={styles.optionsWrap}>
                    {field.options.map((opt) => {
                      const active = val === opt;
                      return (
                        <TouchableOpacity
                          key={opt}
                          onPress={() => setAnswers((prev) => ({ ...prev, [field.key]: opt }))}
                          style={[
                            styles.optChip,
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
                            {opt}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {field.helpText ? (
                    <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>{field.helpText}</Text>
                  ) : null}
                </View>
              );
            }

            return (
              <AppInput
                key={field.key}
                label={label}
                value={val}
                onChangeText={(txt) => setAnswers((prev) => ({ ...prev, [field.key]: txt }))}
                helper={field.helpText ?? undefined}
                multiline={field.type === 'LONG_TEXT'}
                keyboardType={field.type === 'NUMBER' ? 'decimal-pad' : 'default'}
                autoCapitalize="sentences"
              />
            );
          })}

          <AppButton title="Submit application" onPress={submit} loading={saving} />
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { fontSize: 17, fontFamily: 'Inter_600SemiBold' },
  label: { fontSize: 13, fontFamily: 'Inter_600SemiBold' },
  optionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  optChip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
});
