import { OtpRequestSchema, type OtpChannel } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ApiError } from '../../api/client';
import { authApi } from '../../api/endpoints';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { type AuthStackParamList } from '../../navigation/types';
import { fonts, radii, typography, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'OtpLogin'>;

export function OtpLoginScreen({ navigation }: Props) {
  const palette = usePalette();
  const { signInWithOtp } = useAuth();
  const [channel, setChannel] = useState<OtpChannel>('sms');
  const [target, setTarget] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendCode = async () => {
    const parsed = OtpRequestSchema.safeParse({ channel, target: target.trim() });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid target.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.requestOtp(parsed.data);
      setChallengeId(res.challengeId);
      setCooldown(60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to send code.');
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async () => {
    if (!challengeId || code.trim().length !== 6) {
      setError('Enter the 6-digit verification code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signInWithOtp({ challengeId, code: code.trim() });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or expired code.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text style={[styles.heading, { color: palette.foreground }]}>One-time code sign-in</Text>
      {error ? <Banner message={error} /> : null}

      <Card>
        <View style={styles.toggleRow}>
          {(['sms', 'email'] as const).map((c) => (
            <TouchableOpacity
              key={c}
              onPress={() => {
                setChannel(c);
                setChallengeId(null);
                setError(null);
              }}
              style={[
                styles.toggleChip,
                {
                  backgroundColor: channel === c ? palette.primary : palette.muted,
                },
              ]}
            >
              <Text
                style={{
                  color: channel === c ? palette.primaryForeground : palette.foreground,
                  fontFamily: fonts.semibold,
                  fontSize: 13.5,
                }}
              >
                {c === 'sms' ? 'Mobile SMS (+91)' : 'Email'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <AppInput
          label={channel === 'sms' ? 'Mobile number' : 'Email address'}
          value={target}
          onChangeText={setTarget}
          placeholder={channel === 'sms' ? '+919876543210' : 'learner@example.com'}
          keyboardType={channel === 'sms' ? 'phone-pad' : 'email-address'}
        />

        <AppButton
          title={cooldown > 0 ? `Resend in ${cooldown}s` : challengeId ? 'Resend code' : 'Send code'}
          onPress={sendCode}
          loading={busy && !challengeId}
          disabled={cooldown > 0}
          variant={challengeId ? 'outline' : 'primary'}
        />

        {challengeId ? (
          <>
            <AppInput
              label="6-digit code"
              value={code}
              onChangeText={(text) => {
                setCode(text.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
              placeholder="123456"
              keyboardType="number-pad"
              maxLength={6}
            />
            <AppButton title="Verify & Sign in" onPress={verifyCode} loading={busy} />
          </>
        ) : null}
      </Card>

      <AppButton title="Back to password sign-in" variant="ghost" onPress={() => navigation.goBack()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { ...typography.pageTitle },
  toggleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  toggleChip: { flex: 1, minWidth: 120, paddingVertical: 10, paddingHorizontal: 12, borderRadius: radii.md, alignItems: 'center' },
});
