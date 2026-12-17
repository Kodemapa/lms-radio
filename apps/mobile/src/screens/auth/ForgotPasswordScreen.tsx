import { PasswordSchema } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { ApiError } from '../../api/client';
import { authApi } from '../../api/endpoints';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { type AuthStackParamList } from '../../navigation/types';
import { typography, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>;

export function ForgotPasswordScreen({ navigation }: Props) {
  const palette = usePalette();
  const [target, setTarget] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const requestReset = async () => {
    if (!target.trim()) {
      setError('Enter your registered email or +91 mobile number.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.forgotPassword(target.trim());
      setChallengeId(res.challengeId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send reset code.');
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async () => {
    if (!challengeId || code.trim().length !== 6) {
      setError('Enter the 6-digit reset code.');
      return;
    }
    const pw = PasswordSchema.safeParse(newPassword);
    if (!pw.success) {
      const issue = pw.error.issues[0]?.message ?? 'Password does not meet requirements';
      setPasswordError(`${issue}. At least 8 characters with 1 letter and 1 number.`);
      setError(`New password: ${issue} (at least 8 characters with 1 letter and 1 number).`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await authApi.resetPassword({ challengeId, code: code.trim(), newPassword });
      setDoneMessage('Password updated. All previous sessions have been signed out.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text style={[styles.heading, { color: palette.foreground }]}>Reset password</Text>
      {error ? <Banner message={error} /> : null}
      {doneMessage ? <Banner message={doneMessage} tone="success" /> : null}

      <Card>
        <AppInput
          label="Registered email or +91 mobile"
          value={target}
          onChangeText={setTarget}
          placeholder="learner@example.com or +919876543210"
        />
        <AppButton
          title={challengeId ? 'Resend reset code' : 'Send reset code'}
          onPress={requestReset}
          loading={busy && !challengeId}
          variant={challengeId ? 'outline' : 'primary'}
        />

        {challengeId && !doneMessage ? (
          <>
            <AppInput
              label="6-digit reset code"
              value={code}
              onChangeText={(text) => {
                setCode(text.replace(/\D/g, '').slice(0, 6));
                setError(null);
              }}
              keyboardType="number-pad"
              placeholder="123456"
              maxLength={6}
            />
            <AppInput
              label="New password"
              value={newPassword}
              onChangeText={(text) => {
                setNewPassword(text);
                setPasswordError(null);
                setError(null);
              }}
              secureTextEntry
              placeholder="Enter a password"
              helper="At least 8 characters with 1 letter and 1 number."
              error={passwordError}
            />
            <AppButton title="Reset password" onPress={submitReset} loading={busy} />
          </>
        ) : null}
      </Card>

      <AppButton title="Back to Sign in" variant="ghost" onPress={() => navigation.navigate('Login')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { ...typography.pageTitle },
});
