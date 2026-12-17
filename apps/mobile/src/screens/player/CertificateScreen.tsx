import { fillCertificateText, type CertificatePublic } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { Award } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { learningApi } from '../../api/endpoints';
import { AppButton, Badge, Banner, Card, LoadingView, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';
import { formatDateOnly } from '../../utils/format';

type Props = NativeStackScreenProps<AppStackParamList, 'Certificate'>;

export function CertificateScreen({ route }: Props) {
  const { serial } = route.params;
  const palette = usePalette();
  const [cert, setCert] = useState<CertificatePublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await learningApi.certificatePublic(serial);
      setCert(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load certificate.');
    } finally {
      setLoading(false);
    }
  }, [serial]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return <LoadingView label="Loading certificate..." />;
  }

  if (!cert) {
    return (
      <Screen>
        <Banner message={error ?? 'Certificate not found.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  const vars = {
    learnerName: cert.learnerName,
    courseTitle: cert.courseTitle,
    issuedDate: formatDateOnly(cert.issuedAt),
    serial: cert.serial,
  };
  const accent = cert.template.accentColor || palette.primary;
  const logoUri = optionalFileUrl(cert.template.logoAssetId);

  return (
    <Screen>
      <Card style={[styles.certCard, { borderColor: accent, borderWidth: 2 }]}>
        <View style={styles.topRow}>
          {logoUri ? (
            <Image source={{ uri: logoUri }} style={styles.logo} resizeMode="contain" />
          ) : (
            <View style={[styles.emblem, { backgroundColor: palette.primaryLight }]}>
              <Award size={28} color={accent} />
            </View>
          )}
          <Badge label={`Serial: ${cert.serial}`} tone="primary" />
        </View>

        {cert.template.issuerName ? (
          <Text style={[styles.issuer, { color: accent }]}>{cert.template.issuerName}</Text>
        ) : null}
        {cert.template.issuerTagline ? (
          <Text style={[styles.tagline, { color: palette.mutedForeground }]}>
            {cert.template.issuerTagline}
          </Text>
        ) : null}

        <Text style={[styles.heading, { color: palette.foreground }]}>{cert.template.heading}</Text>
        <Text style={[styles.preamble, { color: palette.mutedForeground }]}>
          {fillCertificateText(cert.template.preamble, vars)}
        </Text>
        <Text style={[styles.learnerName, { color: accent }]}>{cert.learnerName}</Text>
        <Text style={[styles.body, { color: palette.foreground }]}>
          {fillCertificateText(cert.template.body, vars)}
        </Text>
        <Text style={[styles.courseTitle, { color: palette.foreground }]}>{cert.courseTitle}</Text>

        <View style={styles.metaRow}>
          <Text style={[styles.meta, { color: palette.mutedForeground }]}>
            Issued on {formatDateOnly(cert.issuedAt)}
          </Text>
          {cert.instructorName ? (
            <Text style={[styles.meta, { color: palette.mutedForeground }]}>
              Faculty: {cert.instructorName}
            </Text>
          ) : null}
        </View>

        {cert.template.signatories.length > 0 ? (
          <View style={[styles.signatories, { borderTopColor: palette.border }]}>
            {cert.template.signatories.map((sig, idx) => (
              <View key={`${sig.name}-${idx}`} style={styles.sigBox}>
                <Text style={[styles.sigName, { color: palette.foreground }]}>{sig.name}</Text>
                <Text style={[styles.sigRole, { color: palette.mutedForeground }]}>
                  {sig.designation}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {cert.template.footerNote ? (
          <Text style={[styles.footerNote, { color: palette.mutedForeground }]}>
            {cert.template.footerNote}
          </Text>
        ) : null}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  certCard: {
    padding: spacing.xl,
    gap: spacing.md,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  logo: {
    width: 64,
    height: 44,
  },
  emblem: {
    width: 52,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  issuer: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  tagline: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  heading: {
    fontSize: 22,
    fontFamily: 'Inter_700Bold',
    marginTop: 6,
  },
  preamble: {
    fontFamily: 'Inter_400Regular', fontSize: 14,
  },
  learnerName: {
    fontSize: 24,
    fontFamily: 'Inter_700Bold',
  },
  body: {
    fontFamily: 'Inter_400Regular', fontSize: 15,
    lineHeight: 22,
  },
  courseTitle: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: 4,
  },
  meta: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  signatories: {
    borderTopWidth: 1,
    paddingTop: spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.lg,
  },
  sigBox: {
    minWidth: 120,
  },
  sigName: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  sigRole: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  footerNote: {
    fontFamily: 'Inter_400Regular', fontSize: 12,
    lineHeight: 16,
  },
});
