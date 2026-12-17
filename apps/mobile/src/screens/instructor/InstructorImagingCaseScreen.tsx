import {
  AnnotationTermSchema,
  type AnnotationTerm,
  type InstructorImagingCase,
} from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { Monitor, Plus, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { instructorApi } from '../../api/instructor-endpoints';
import { AppButton, AppInput, Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'InstructorImagingCase'>;

export function InstructorImagingCaseScreen({ route, navigation }: Props) {
  const { lessonId, courseId, lessonTitle } = route.params;
  const palette = usePalette();
  const [imagingCase, setImagingCase] = useState<InstructorImagingCase | null>(null);
  const [dictionary, setDictionary] = useState<AnnotationTerm[]>([]);
  const [abbr, setAbbr] = useState('');
  const [termName, setTermName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      navigation.setOptions({ title: `Imaging · ${lessonTitle}` });
      const [dict, ic] = await Promise.all([
        instructorApi.annotationDictionary(courseId),
        instructorApi.imagingCase(lessonId).catch(() => null),
      ]);
      setDictionary(dict);
      setImagingCase(ic);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load imaging case.');
    } finally {
      setLoading(false);
    }
  }, [courseId, lessonId, lessonTitle, navigation]);

  useEffect(() => {
    void load();
  }, [load]);

  const addTerm = async () => {
    setError(null);
    setNotice(null);
    const parsed = AnnotationTermSchema.safeParse({
      abbr: abbr.trim(),
      name: termName.trim(),
      description: null,
      loincCode: null,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid shorthand term.');
      return;
    }
    setSaving(true);
    try {
      const updated = await instructorApi.saveAnnotationDictionary(courseId, [
        ...dictionary,
        parsed.data,
      ]);
      setDictionary(updated);
      setAbbr('');
      setTermName('');
      setNotice('Annotation shorthand dictionary saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save dictionary.');
    } finally {
      setSaving(false);
    }
  };

  const removeTerm = async (index: number) => {
    setSaving(true);
    try {
      const updated = await instructorApi.saveAnnotationDictionary(
        courseId,
        dictionary.filter((_, i) => i !== index),
      );
      setDictionary(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update dictionary.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingView label="Loading DICOM case…" />;

  return (
    <Screen refreshing={false} onRefresh={() => void load()}>
      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <Card tone="wash">
        <View style={styles.rowIcon}>
          <Monitor size={18} color={palette.primary} />
          <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
            Cornerstone DICOM Caliper Editor
          </Text>
        </View>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, lineHeight: 19 }}>
          Drawing reference measurement lines, ellipses and polygons directly on multi-frame DICOM ultrasound scans requires the desktop/web Cornerstone canvas. You can inspect case summaries and edit the course shorthand dictionary here.
        </Text>
      </Card>

      {imagingCase ? (
        <Card>
          <Text style={[styles.heading, { color: palette.foreground }]}>Case summary</Text>
          {imagingCase.instructions ? (
            <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{imagingCase.instructions}</Text>
          ) : null}
          <View style={styles.badges}>
            <Badge label={`${imagingCase.images.length} DICOM images`} tone="primary" />
            <Badge label={`${imagingCase.annotations.length} annotations`} />
            <Badge label={`${imagingCase.findings.length} findings`} />
            <Badge label={`${imagingCase.reportFields.length} report fields`} />
          </View>
          {imagingCase.images.map((img) => (
            <View key={img.assetId} style={[styles.subRow, { borderTopColor: palette.border }]}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                {img.label}
              </Text>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
                {img.columns}×{img.rows} · {img.frames} frames ·{' '}
                {img.calibration ? `${img.calibration.mmPerPxX.toFixed(3)} mm/px` : 'Uncalibrated'}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}

      <Card>
        <Text style={[styles.heading, { color: palette.foreground }]}>
          Course annotation shorthand ({dictionary.length})
        </Text>
        {dictionary.map((t, i) => (
          <View key={t.abbr} style={[styles.subRow, { borderTopColor: palette.border }]}>
            <View style={styles.rowBetween}>
              <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
                {t.abbr} — {t.name}
              </Text>
              <TouchableOpacity onPress={() => void removeTerm(i)} style={{ padding: 4 }}>
                <Trash2 size={14} color={palette.destructive} />
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <AppInput label="Abbreviation (e.g. CSP, 4CV)" value={abbr} onChangeText={setAbbr} />
        <AppInput
          label="Full anatomical name"
          value={termName}
          onChangeText={setTermName}
          autoCapitalize="sentences"
        />
        <AppButton
          title="Add shorthand term"
          icon={<Plus size={14} color={palette.primaryForeground} />}
          loading={saving}
          onPress={() => void addTerm()}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  subRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, gap: 3 },
});
