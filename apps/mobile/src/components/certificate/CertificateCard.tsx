import {
  CERTIFICATE_SCORE_ABOVE_PERCENT,
  CertificateScoreSchema,
  type PlayerOutline,
} from '@obgyn/types';
import { Award } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ApiError } from '../../api/client';
import { learningApi } from '../../api/endpoints';
import { fonts, spacing, usePalette } from '../../theme/tokens';
import { AppButton, Banner, Card } from '../ui';
import { CERTIFICATE } from './certificateText';

/**
 * Certificate status for an enrolled learner, as in the desktop course player
 * (apps/web/src/components/player/certificate-card.tsx): locked until every lesson is
 * complete and the score is above the pass mark, then "Get my certificate", then "View
 * certificate". The API makes the decision; this only shows it. When the course gives no
 * certificate, says so once the learner has finished it.
 */
export function CertificateCard({
  outline,
  onOpen,
}: {
  outline: PlayerOutline;
  onOpen: (serial: string) => void;
}) {
  const palette = usePalette();
  const [state, setState] = useState<'idle' | 'pending' | 'fee'>('idle');
  const [error, setError] = useState<string | null>(null);
  const { course, progress, certificateSerial: serial, certificateScore: score } = outline;
  if (!outline.enrolled) return null;

  const complete = progress.total > 0 && progress.completed === progress.total;
  if (!course.certificateEnabled) {
    if (!complete) return null;
    return (
      <Card>
        <Text style={[styles.note, { color: palette.mutedForeground }]}>{CERTIFICATE.notOffered}</Text>
      </Card>
    );
  }
  const percent = score?.percent ?? null;
  const above = score?.abovePercent ?? CERTIFICATE_SCORE_ABOVE_PERCENT;
  const scoreTooLow = score?.met === false;
  const hasFee = (course.certificateFeePaise ?? 0) > 0;

  const claim = async () => {
    setState('pending');
    setError(null);
    try {
      const issued = await learningApi.claimCertificate(course.slug);
      setState('idle');
      onOpen(issued.serial);
    } catch (err) {
      const fee = err instanceof ApiError && err.status === 402;
      setState(fee ? 'fee' : 'idle');
      if (!fee) setError(claimError(err));
    }
  };

  return (
    <Card>
      <View style={styles.row}>
        <Award size={20} color={palette.primary} />
        <Text style={[styles.title, { color: palette.foreground }]}>
          {complete ? CERTIFICATE.finishTitle : CERTIFICATE.incomplete}
        </Text>
      </View>
      {serial ? (
        <AppButton title={CERTIFICATE.view} onPress={() => onOpen(serial)} />
      ) : complete && scoreTooLow ? (
        <Text style={[styles.note, { color: palette.mutedForeground }]}>
          {CERTIFICATE.scoreTooLow(percent ?? 0, above)}
        </Text>
      ) : complete ? (
        hasFee || state === 'fee' ? (
          <Text style={[styles.note, { color: palette.mutedForeground }]}>{CERTIFICATE.fee}</Text>
        ) : (
          <AppButton title={CERTIFICATE.get} loading={state === 'pending'} onPress={() => void claim()} />
        )
      ) : percent !== null ? (
        <Text style={[styles.note, { color: palette.mutedForeground }]}>
          {CERTIFICATE.score(percent, above)}
        </Text>
      ) : null}
      {error ? <Banner message={error} /> : null}
    </Card>
  );
}

/** What the API refused, in words: the card can be out of date when the button is tapped. */
function claimError(err: unknown): string {
  if (!(err instanceof ApiError)) return CERTIFICATE.claimFailed;
  if (err.code === 'NO_CERTIFICATE') return CERTIFICATE.notOffered;
  if (err.code === 'COURSE_INCOMPLETE') return CERTIFICATE.incomplete;
  if (err.code === 'SCORE_TOO_LOW') {
    const score = CertificateScoreSchema.safeParse(err.details);
    if (score.success) return CERTIFICATE.scoreTooLow(score.data.percent ?? 0, score.data.abovePercent);
  }
  return CERTIFICATE.claimFailed;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  note: { fontFamily: fonts.regular, fontSize: 13, lineHeight: 19 },
});
