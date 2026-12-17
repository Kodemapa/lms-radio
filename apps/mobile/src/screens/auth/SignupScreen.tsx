import { INDIAN_MOBILE_REGEX, PasswordSchema } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { ApiError } from '../../api/client';
import { authApi } from '../../api/endpoints';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { type AuthStackParamList } from '../../navigation/types';
import { typography, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'Signup'>;

export function SignupScreen({ navigation }: Props) {
  const palette = usePalette();
  const { signUp } = useAuth();
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('+91');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const sendMobileOtp = async () => {
    const cleaned = phone.trim();
    if (!INDIAN_MOBILE_REGEX.test(cleaned)) {
      setError('Enter a valid mobile number like +919876543210.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.requestOtp({ channel: 'sms', target: cleaned });
      setChallengeId(res.challengeId);
      setCooldown(60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send mobile OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignup = async () => {
    if (displayName.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (!INDIAN_MOBILE_REGEX.test(phone.trim())) {
      setError('Enter a valid +91 mobile number.');
      return;
    }
    const pw = PasswordSchema.safeParse(password);
    if (!pw.success) {
      const issue = pw.error.issues[0]?.message ?? 'Password does not meet requirements';
      setPasswordError(`${issue}. At least 8 characters with 1 letter and 1 number.`);
      setError(`Password: ${issue} (at least 8 characters with 1 letter and 1 number).`);
      return;
    }
    if (!challengeId || code.trim().length !== 6) {
      setError('Verify your mobile number with the 6-digit OTP first.');
      return;
    }
    if (!acceptTerms) {
      setError('Accept the Terms of Use and Privacy Notice to continue.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await signUp({
        displayName: displayName.trim(),
        phone: phone.trim(),
        email: email.trim(),
        password,
        challengeId,
        code: code.trim(),
        acceptTerms: true,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text style={[styles.heading, { color: palette.foreground }]}>Create learner account</Text>
      {error ? <Banner message={error} /> : null}

      <Card>
        <AppInput
          label="Full name"
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Dr. Ananya Sharma"
          autoCapitalize="words"
        />
        <AppInput
          label="Mobile number (+91)"
          value={phone}
          onChangeText={setPhone}
          placeholder="+919876543210"
          keyboardType="phone-pad"
        />
        <AppButton
          title={cooldown > 0 ? `Resend OTP in ${cooldown}s` : challengeId ? 'Resend mobile OTP' : 'Verify mobile via OTP'}
          onPress={sendMobileOtp}
          variant="outline"
          disabled={cooldown > 0}
          loading={busy && !challengeId}
        />

        {challengeId ? (
          <AppInput
            label="Mobile verification code"
            value={code}
            onChangeText={(text) => {
              setCode(text.replace(/\D/g, '').slice(0, 6));
              setError(null);
            }}
            placeholder="6-digit OTP"
            keyboardType="number-pad"
            maxLength={6}
          />
        ) : null}

        <AppInput
          label="Email (optional)"
          value={email}
          onChangeText={setEmail}
          placeholder="you@hospital.org"
          keyboardType="email-address"
        />
        <AppInput
          label="Password"
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            setPasswordError(null);
            setError(null);
          }}
          placeholder="Enter a password"
          helper="At least 8 characters with 1 letter and 1 number."
          error={passwordError}
          secureTextEntry
        />

        <View style={styles.consentRow}>
          <Switch value={acceptTerms} onValueChange={setAcceptTerms} />
          <Text style={[styles.consentText, { color: palette.mutedForeground }]}>
            I agree to the Terms of Use and Privacy Notice (DPDP consent).
          </Text>
        </View>

        <AppButton title="Create account" onPress={handleSignup} loading={busy} />
      </Card>

      <AppButton title="Already have an account? Sign in" variant="ghost" onPress={() => navigation.goBack()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { ...typography.pageTitle },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  consentText: { flex: 1, ...typography.bodyMuted },
});
