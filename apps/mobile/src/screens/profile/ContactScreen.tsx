import { ContactMessageInputSchema, type SiteSettings } from '@obgyn/types';
import { CheckSquare, Mail, MapPin, Phone, Send, Square } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { contentApi } from '../../api/endpoints';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { usePalette } from '../../theme/tokens';

export function ContactScreen() {
  const palette = usePalette();
  const { user } = useAuth();
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [name, setName] = useState(user?.displayName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      setSettings(await contentApi.settings());
    } catch {
      // Optional contact info
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const submit = async () => {
    setError(null);
    setSent(false);
    if (!consent) {
      setError('Please tick the consent box so our support team can process your enquiry.');
      return;
    }

    const parsed = ContactMessageInputSchema.safeParse({
      name: name.trim(),
      email: email.trim(),
      phone: phone.trim(),
      subject: subject.trim(),
      message: message.trim(),
      consent: true,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please check the contact fields.');
      return;
    }

    setSending(true);
    try {
      await contentApi.submitContact(parsed.data);
      setSubject('');
      setMessage('');
      setConsent(false);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send your message.');
    } finally {
      setSending(false);
    }
  };

  const hasSupportInfo = Boolean(
    settings?.supportEmail || settings?.supportPhone || settings?.address,
  );

  return (
    <Screen>
      {hasSupportInfo ? (
        <Card tone="wash">
          <Text style={[styles.heading, { color: palette.foreground }]}>Support desk</Text>
          {settings?.supportEmail ? (
            <View style={styles.infoRow}>
              <Mail size={15} color={palette.primary} />
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{settings.supportEmail}</Text>
            </View>
          ) : null}
          {settings?.supportPhone ? (
            <View style={styles.infoRow}>
              <Phone size={15} color={palette.primary} />
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{settings.supportPhone}</Text>
            </View>
          ) : null}
          {settings?.address ? (
            <View style={styles.infoRow}>
              <MapPin size={15} color={palette.primary} />
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13, flex: 1 }}>
                {settings.address}
              </Text>
            </View>
          ) : null}
        </Card>
      ) : null}

      {error ? <Banner message={error} /> : null}
      {sent ? (
        <Banner tone="success" message="Thank you! Your message has been delivered to our team." />
      ) : null}

      <Card>
        <Text style={[styles.heading, { color: palette.foreground }]}>Send a message</Text>
        <AppInput label="Your name *" value={name} onChangeText={setName} autoCapitalize="words" />
        <AppInput
          label="Email address *"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
        />
        <AppInput
          label="Phone (optional)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        <AppInput
          label="Subject *"
          value={subject}
          onChangeText={setSubject}
          autoCapitalize="sentences"
        />
        <AppInput
          label="Message *"
          value={message}
          onChangeText={setMessage}
          multiline
          autoCapitalize="sentences"
          helper="At least 10 characters"
        />

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => setConsent((v) => !v)}
          style={styles.consentRow}
        >
          {consent ? (
            <CheckSquare size={20} color={palette.primary} />
          ) : (
            <Square size={20} color={palette.mutedForeground} />
          )}
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, flex: 1, lineHeight: 18 }}>
            I consent to GIFS e-LMS processing these details to reply to my enquiry.
          </Text>
        </TouchableOpacity>

        <AppButton
          title="Send message"
          icon={<Send size={15} color={palette.primaryForeground} />}
          onPress={submit}
          loading={sending}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
});
