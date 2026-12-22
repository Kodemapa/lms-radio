import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import { Shield } from 'lucide-react-native';
import React, { useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type TextInput } from 'react-native';
import { ApiError } from '../../api/client';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { type AuthStackParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { fonts, typography, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export function LoginScreen({ navigation }: Props) {
  const palette = usePalette();
  const { scaleFont, isCompact } = useResponsive();
  const { signInWithPassword, authBanner, clearBanner } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  const submit = async () => {
    clearBanner();
    if (!identifier.trim() || !password) {
      setError('Enter your email or +91 mobile number and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signInWithPassword(identifier, password);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} style={[styles.container, { paddingTop: isCompact ? 8 : 16 }]}>
      <View style={styles.hero}>
        <View style={[styles.badgeIcon, { backgroundColor: palette.primaryLight }]}>
          <Shield size={24} color={palette.primary} />
        </View>
        <Text style={[styles.heading, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(22) }]}>
          Sign in to GIFS e-LMS
        </Text>
        <Text style={[styles.subheading, { color: palette.mutedForeground }]}>
          Protected fetal ultrasound & radiology training on mobile.
        </Text>
      </View>

      {authBanner ? <Banner message={authBanner} /> : null}
      {error ? <Banner message={error} /> : null}

      <Card>
        <AppInput
          label="Email or Mobile (+91…)"
          value={identifier}
          onChangeText={setIdentifier}
          placeholder="Enter email or mobile"
          keyboardType="email-address"
          autoComplete="username"
          textContentType="username"
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <AppInput
          label="Password"
          value={password}
          onChangeText={setPassword}
          placeholder="Enter your password"
          secureTextEntry
          inputRef={passwordRef}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
        />
        <AppButton title="Sign in" onPress={submit} loading={busy} />

        <View style={styles.linksRow}>
          <TouchableOpacity onPress={() => navigation.navigate('OtpLogin')}>
            <Text style={[styles.link, { color: palette.primary }]}>Use a one-time code instead</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('ForgotPassword')}>
            <Text style={[styles.link, { color: palette.primary }]}>Forgot password?</Text>
          </TouchableOpacity>
        </View>
      </Card>

      <View style={styles.footerRow}>
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>New learner? </Text>
        <TouchableOpacity onPress={() => navigation.navigate('Signup')}>
          <Text style={[styles.link, { color: palette.primary }]}>Create an account</Text>
        </TouchableOpacity>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  hero: { gap: 6 },
  badgeIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heading: { ...typography.pageTitle },
  subheading: { ...typography.bodyMuted },
  linksRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  link: { fontFamily: fonts.semibold, fontSize: 13.5 },
  footerRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', marginTop: 4 },
});
