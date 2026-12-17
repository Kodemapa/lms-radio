import { type MySubmission } from '@obgyn/types';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { CheckSquare, FileUp, Image as ImageIcon, Square } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { learningApi, uploadLearnerFile } from '../../api/endpoints';
import { AppButton, AppInput, Badge, Banner, Card } from '../../components/ui';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateTime } from '../../utils/format';

interface Props {
  lessonId: string;
  instructions: string;
  points: number | null;
  submissionKinds: ('IMAGE' | 'PDF')[];
  initialSubmission: MySubmission | null;
  enrolled: boolean;
  onCompletedChange: (completed: boolean) => void;
}

interface PendingAttachment {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'IMAGE' | 'PDF';
}

export function AssignmentLessonView({
  lessonId,
  instructions,
  points,
  submissionKinds,
  initialSubmission,
  enrolled,
  onCompletedChange,
}: Props) {
  const palette = usePalette();
  const [submission, setSubmission] = useState<MySubmission | null>(initialSubmission);
  const [text, setText] = useState(initialSubmission?.text ?? '');
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [deidentified, setDeidentified] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pickPdf = async () => {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({
      type: 'application/pdf',
      copyToCacheDirectory: true,
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    if (!asset) return;
    setAttachment({
      uri: asset.uri,
      fileName: asset.name ?? 'submission.pdf',
      mimeType: asset.mimeType ?? 'application/pdf',
      sizeBytes: asset.size ?? 1,
      kind: 'PDF',
    });
  };

  const pickImage = async () => {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Photo library permission is needed to attach an image.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    if (!asset) return;
    setAttachment({
      uri: asset.uri,
      fileName: asset.fileName ?? 'scan.jpg',
      mimeType: asset.mimeType ?? 'image/jpeg',
      sizeBytes: asset.fileSize ?? 1,
      kind: 'IMAGE',
    });
  };

  const handleSubmit = async () => {
    const trimmed = text.trim();
    if (!trimmed && !attachment && !submission?.fileAssetId) {
      setError('Write an answer or attach a file.');
      return;
    }
    if (attachment && !deidentified) {
      setError('Confirm all patient names/identifiers are removed before uploading.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      let fileAssetId = submission?.fileAssetId ?? null;
      if (attachment) {
        fileAssetId = await uploadLearnerFile({
          uri: attachment.uri,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          sizeBytes: attachment.sizeBytes,
          kind: attachment.kind,
          deidentified: true,
        });
      }
      const next = await learningApi.submitAssignment(lessonId, {
        text: trimmed || null,
        fileAssetId,
      });
      setSubmission(next);
      setAttachment(null);
      setNotice('Assignment submitted for review.');
      if (next.status === 'APPROVED') {
        onCompletedChange(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={{ gap: spacing.md }}>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <Card>
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: palette.foreground }]}>Assignment Instructions</Text>
          {points !== null ? <Badge label={`${points} pts`} tone="primary" /> : null}
        </View>
        <Text style={[styles.body, { color: palette.mutedForeground }]}>{instructions}</Text>
      </Card>

      {submission ? (
        <Card>
          <View style={styles.headerRow}>
            <Text style={[styles.title, { color: palette.foreground }]}>Latest Submission</Text>
            <Badge
              label={submission.status}
              tone={
                submission.status === 'APPROVED'
                  ? 'success'
                  : submission.status === 'REJECTED'
                    ? 'destructive'
                    : 'accent'
              }
            />
          </View>
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>
            Updated {formatDateTime(submission.updatedAt)}
            {submission.fileName ? ` · File: ${submission.fileName}` : ''}
          </Text>
          {submission.feedback ? (
            <Banner message={`Instructor feedback: ${submission.feedback}`} tone="primary" />
          ) : null}
        </Card>
      ) : null}

      <Card>
        <AppInput
          label="Written Response"
          value={text}
          onChangeText={setText}
          placeholder="Enter your clinical interpretation or response..."
          multiline
        />

        {submissionKinds.length > 0 ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={[styles.label, { color: palette.foreground }]}>Attachment</Text>
            <View style={styles.attachRow}>
              {submissionKinds.includes('PDF') ? (
                <AppButton
                  title="Attach PDF"
                  variant="secondary"
                  icon={<FileUp size={16} color={palette.primary} />}
                  onPress={() => void pickPdf()}
                  style={{ flex: 1 }}
                />
              ) : null}
              {submissionKinds.includes('IMAGE') ? (
                <AppButton
                  title="Attach Image"
                  variant="secondary"
                  icon={<ImageIcon size={16} color={palette.primary} />}
                  onPress={() => void pickImage()}
                  style={{ flex: 1 }}
                />
              ) : null}
            </View>

            {attachment ? (
              <View style={{ gap: spacing.xs }}>
                <Text style={[styles.meta, { color: palette.primary }]}>
                  Selected: {attachment.fileName}
                </Text>
                <TouchableOpacity
                  onPress={() => setDeidentified((v) => !v)}
                  style={styles.checkRow}
                >
                  {deidentified ? (
                    <CheckSquare size={18} color={palette.primary} />
                  ) : (
                    <Square size={18} color={palette.mutedForeground} />
                  )}
                  <Text style={[styles.checkText, { color: palette.foreground }]}>
                    I confirm all patient names, dates of birth, and identifiers are removed from
                    this clinical file.
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        ) : null}

        <AppButton
          title={submission ? 'Update Submission' : 'Submit Assignment'}
          disabled={!enrolled}
          loading={submitting}
          onPress={() => void handleSubmit()}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  body: {
    fontFamily: 'Inter_400Regular', fontSize: 14,
    lineHeight: 20,
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 13,
  },
  label: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  attachRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
    paddingTop: 4,
  },
  checkText: {
    flex: 1,
    fontFamily: 'Inter_400Regular', fontSize: 12,
    lineHeight: 17,
  },
});
