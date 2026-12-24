import { type CertificatePublic } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { BadgeCheck, Printer, Share2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { learningApi } from '../../api/endpoints';
import { CertificateView } from '../../components/certificate/CertificateView';
import { CERTIFICATE, certificateVerifyUrl } from '../../components/certificate/certificateText';
import { printCertificate } from '../../components/certificate/printCertificate';
import { AppButton, Banner, LoadingView, Screen } from '../../components/ui';
import { type AppStackParamList } from '../../navigation/types';
import { fonts, spacing, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'Certificate'>;

/** Below this width the small print is unreadable, so narrow phones scroll sideways instead. */
const MIN_CERTIFICATE_WIDTH = 680;

/** A certificate in the course's own design, as on desktop (/certificates/[serial]). */
export function CertificateScreen({ route }: Props) {
  const { serial } = route.params;
  const palette = usePalette();
  const [cert, setCert] = useState<CertificatePublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setCert(await learningApi.certificatePublic(serial));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load certificate.');
    } finally {
      setLoading(false);
    }
  }, [serial]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingView label="Loading certificate..." />;

  if (!cert) {
    return (
      <Screen>
        <Banner message={error ?? 'Certificate not found.'} tone="destructive" />
        <AppButton title="Retry" onPress={() => void load()} />
      </Screen>
    );
  }

  const print = async () => {
    setPrinting(true);
    setError(null);
    try {
      await printCertificate(cert);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      // iOS reports closing the print screen as an error; that isn't a failure.
      if (!/did not complete/i.test(message)) {
        setError(message === CERTIFICATE.printUnavailable ? message : CERTIFICATE.printFailed);
      }
    } finally {
      setPrinting(false);
    }
  };

  const share = () => {
    const url = certificateVerifyUrl(cert.serial);
    void Share.share({ message: `${cert.courseTitle}\n${CERTIFICATE.serial(cert.serial)}\n${url}` }).catch(
      () => undefined,
    );
  };

  return (
    <Screen>
      {error ? <Banner message={error} tone="destructive" /> : null}
      <View style={styles.verified}>
        <BadgeCheck size={20} color={palette.success} />
        <Text style={[styles.verifiedText, { color: palette.success }]}>{CERTIFICATE.verified}</Text>
      </View>

      <View onLayout={(e) => setAvailable(e.nativeEvent.layout.width)}>
        {available > 0 ? (
          <ScrollView horizontal>
            <CertificateView cert={cert} width={Math.max(available, MIN_CERTIFICATE_WIDTH)} />
          </ScrollView>
        ) : null}
      </View>

      <AppButton
        title={CERTIFICATE.print}
        loading={printing}
        onPress={() => void print()}
        icon={<Printer size={16} color={palette.primaryForeground} />}
      />
      <AppButton
        title={CERTIFICATE.share}
        variant="outline"
        onPress={share}
        icon={<Share2 size={16} color={palette.primary} />}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  verified: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  verifiedText: { flex: 1, fontFamily: fonts.medium, fontSize: 14 },
});
