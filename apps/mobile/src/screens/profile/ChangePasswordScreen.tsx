import { ChangePasswordSchema, type OtpChannel } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { authApi } from '../../api/endpoints';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'ChangePassword'>;

export function ChangePasswordScreen({ navigation }: Props) {
  const palette = usePalette();
  const { user } = useAuth();
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [currentPassword, setCurrentPassword] = useState('');
  const [channel, setChannel] = useState<OtpChannel>(user?.phone ? 'sms' : 'email');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleRequestOtp = async () => {
    setRequesting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authApi.requestPasswordChangeOtp(channel);
      setChallengeId(res.challengeId);
      setNotice('Verification code sent. Check your messages and enter the 6-digit code.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setRequesting(false);
    }
  };

  const handleSubmit = async () => {
    setError(null);
    setNotice(null);
    const candidate =
      mode === 'password'
        ? { currentPassword, newPassword }
        : { challengeId: challengeId ?? undefined, code: code.trim(), newPassword };

    const parsed = ChangePasswordSchema.safeParse(candidate);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const msg = firstIssue?.message ?? 'Check password requirements.';
      setError(firstIssue?.path?.[0] === 'newPassword' ? `New password: ${msg}` : msg);
      return;
    }

    setSaving(true);
    try {
      await authApi.changePassword(parsed.data);
      setNotice('Password updated.');
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      {error ? <Banner message={error} tone="destructive" /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      <View style={styles.tabs}>
        <TouchableOpacity
          onPress={() => setMode('password')}
          style={[
            styles.tab,
            {
              backgroundColor: mode === 'password' ? palette.primaryLight : palette.card,
              borderColor: mode === 'password' ? palette.primary : palette.border,
            },
          ]}
        >
          <Text style={{ color: mode === 'password' ? palette.primary : palette.foreground, fontFamily: 'Inter_600SemiBold' }}>
            Current Password
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setMode('otp')}
          style={[
            styles.tab,
            {
              backgroundColor: mode === 'otp' ? palette.primaryLight : palette.card,
              borderColor: mode === 'otp' ? palette.primary : palette.border,
            },
          ]}
        >
          <Text style={{ color: mode === 'otp' ? palette.primary : palette.foreground, fontFamily: 'Inter_600SemiBold' }}>
            Verify via OTP
          </Text>
        </TouchableOpacity>
      </View>

      <Card>
        {mode === 'password' ? (
          <AppInput
            label="Current Password"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
          />
        ) : (
          <View style={{ gap: spacing.sm }}>
            <View style={styles.tabs}>
              {(['sms', 'email'] as const).map((ch) => (
                <TouchableOpacity
                  key={ch}
                  onPress={() => setChannel(ch)}
                  style={[
                    styles.tab,
                    {
                      backgroundColor: channel === ch ? palette.primaryLight : palette.card,
                      borderColor: channel === ch ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={{ color: channel === ch ? palette.primary : palette.foreground, fontFamily: 'Inter_600SemiBold' }}>
                    {ch.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <AppButton
              title={challengeId ? 'Resend Code' : 'Send One-Time Code'}
              variant="secondary"
              loading={requesting}
              onPress={() => void handleRequestOtp()}
            />
            {challengeId ? (
              <AppInput
                label="6-Digit OTP"
                value={code}
                onChangeText={(text) => {
                  setCode(text.replace(/\D/g, '').slice(0, 6));
                  setError(null);
                }}
                keyboardType="number-pad"
                placeholder="123456"
                maxLength={6}
              />
            ) : null}
          </View>
        )}

        <AppInput
          label="New Password"
          value={newPassword}
          onChangeText={setNewPassword}
          secureTextEntry
          helper="At least 8 characters with 1 letter and 1 number."
        />

        <AppButton title="Update Password" loading={saving} onPress={() => void handleSubmit()} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
});
