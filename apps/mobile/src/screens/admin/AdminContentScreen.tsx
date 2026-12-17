import {
  ContentPageInputSchema,
  FaqInputSchema,
  SiteSettingsSchema,
  THEME_PREFERENCES,
  type AdminMailStatus,
  type ContentPage,
  type Faq,
  type MessageOverride,
  type SiteSettings,
  type ThemePreference,
} from '@obgyn/types';
import { Edit2, Mail, Plus, Send, Trash2, X } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { adminApi } from '../../api/admin-endpoints';
import { AppScrollView } from '../../components/AppScrollView';
import {
  AppBackdrop,
  AppButton,
  AppInput,
  Badge,
  Banner,
  Card,
  LoadingView,
  Screen,
} from '../../components/ui';
import { radii, usePalette } from '../../theme/tokens';

type Section = 'pages' | 'faqs' | 'settings' | 'text' | 'mail';

export function AdminContentScreen() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const [section, setSection] = useState<Section>('pages');
  const [pages, setPages] = useState<ContentPage[]>([]);
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [overrides, setOverrides] = useState<MessageOverride[]>([]);
  const [mail, setMail] = useState<AdminMailStatus | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Page editor modal
  const [pageModal, setPageModal] = useState(false);
  const [editPage, setEditPage] = useState<ContentPage | null>(null);
  const [pageSlug, setPageSlug] = useState('');
  const [pageTitle, setPageTitle] = useState('');
  const [pageBody, setPageBody] = useState('');
  const [pagePublished, setPagePublished] = useState(true);

  // FAQ editor modal
  const [faqModal, setFaqModal] = useState(false);
  const [editFaq, setEditFaq] = useState<Faq | null>(null);
  const [faqQ, setFaqQ] = useState('');
  const [faqA, setFaqA] = useState('');
  const [faqPos, setFaqPos] = useState('0');
  const [faqPublished, setFaqPublished] = useState(true);

  // UI Override inputs
  const [ovrKey, setOvrKey] = useState('');
  const [ovrVal, setOvrVal] = useState('');

  // Mail test
  const [testTo, setTestTo] = useState('');

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      setError(null);
      const [p, f, s, m, ms] = await Promise.all([
        adminApi.pages(),
        adminApi.faqs(),
        adminApi.settings(),
        adminApi.messageOverrides(),
        adminApi.mailStatus(),
      ]);
      setPages(p);
      setFaqs(f);
      setSettings(s);
      setOverrides(m);
      setMail(ms);
      if (ms.adminEmail) setTestTo((prev) => prev || ms.adminEmail || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin content.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const savePage = async () => {
    setError(null);
    const parsed = ContentPageInputSchema.safeParse({
      slug: pageSlug.trim().toLowerCase(),
      locale: 'en',
      title: pageTitle.trim(),
      body: pageBody.trim(),
      published: pagePublished,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid page data.');
      return;
    }
    setSaving(true);
    try {
      if (editPage) await adminApi.updatePage(editPage.id, parsed.data);
      else await adminApi.createPage(parsed.data);
      setPageModal(false);
      setNotice('Page saved.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save page.');
    } finally {
      setSaving(false);
    }
  };

  const deletePage = (p: ContentPage) => {
    Alert.alert('Delete page?', `Delete "${p.title}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await adminApi.deletePage(p.id);
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  const saveFaq = async () => {
    setError(null);
    const parsed = FaqInputSchema.safeParse({
      locale: 'en',
      question: faqQ.trim(),
      answer: faqA.trim(),
      position: Number(faqPos) || 0,
      published: faqPublished,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid FAQ fields.');
      return;
    }
    setSaving(true);
    try {
      if (editFaq) await adminApi.updateFaq(editFaq.id, parsed.data);
      else await adminApi.createFaq(parsed.data);
      setFaqModal(false);
      setNotice('FAQ saved.');
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save FAQ.');
    } finally {
      setSaving(false);
    }
  };

  const deleteFaq = (f: Faq) => {
    Alert.alert('Delete FAQ?', f.question, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await adminApi.deleteFaq(f.id);
              await load(true);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Delete failed.');
            }
          })();
        },
      },
    ]);
  };

  const saveSiteSettings = async () => {
    if (!settings) return;
    setError(null);
    setNotice(null);
    const parsed = SiteSettingsSchema.safeParse(settings);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Invalid site settings.');
      return;
    }
    setSaving(true);
    try {
      const updated = await adminApi.saveSettings(parsed.data);
      setSettings(updated);
      setNotice('Site settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save site settings.');
    } finally {
      setSaving(false);
    }
  };

  const saveOverride = async (key: string, value: string | null) => {
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await adminApi.saveMessageOverride({ locale: 'en', key: key.trim(), value });
      setOvrKey('');
      setOvrVal('');
      setNotice(value ? `Saved override for ${key}.` : `Restored default text for ${key}.`);
      await load(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save text override.');
    } finally {
      setSaving(false);
    }
  };

  const sendTestMail = async () => {
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const res = await adminApi.sendMailTest(testTo.trim());
      if (res.sent) {
        setNotice(`Test email sent to ${testTo.trim()}.`);
      } else {
        setError(`Test email failed (${res.error ?? 'ERROR'}): ${res.detail ?? ''}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send test email.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingView label="Loading content & settings…" />;

  return (
    <Screen refreshing={refreshing} onRefresh={() => void load(true)}>
      <AppScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        contentContainerStyle={styles.chipsRow}
      >
        {(
          [
            ['pages', `Pages (${pages.length})`],
            ['faqs', `FAQs (${faqs.length})`],
            ['settings', 'Site Settings'],
            ['text', `UI Text (${overrides.length})`],
            ['mail', 'Mail'],
          ] as [Section, string][]
        ).map(([key, label]) => {
          const active = section === key;
          return (
            <TouchableOpacity
              key={key}
              onPress={() => setSection(key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? palette.primary : palette.card,
                  borderColor: active ? palette.primary : palette.border,
                },
              ]}
            >
              <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </AppScrollView>

      {error ? <Banner message={error} /> : null}
      {notice ? <Banner message={notice} tone="success" /> : null}

      {section === 'pages' ? (
        <>
          <AppButton
            title="New content page"
            icon={<Plus size={15} color={palette.primaryForeground} />}
            onPress={() => {
              setEditPage(null);
              setPageSlug('');
              setPageTitle('');
              setPageBody('');
              setPagePublished(true);
              setPageModal(true);
            }}
          />
          {pages.map((p) => (
            <Card key={p.id}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.foreground, fontSize: 15, fontFamily: 'Inter_600SemiBold' }}>{p.title}</Text>
                  <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>/{p.slug}</Text>
                </View>
                <Badge label={p.published ? 'PUBLISHED' : 'DRAFT'} tone={p.published ? 'success' : 'neutral'} />
              </View>
              <View style={styles.actionsRow}>
                <AppButton
                  title="Edit"
                  variant="outline"
                  icon={<Edit2 size={14} color={palette.primary} />}
                  onPress={() => {
                    setEditPage(p);
                    setPageSlug(p.slug);
                    setPageTitle(p.title);
                    setPageBody(p.body);
                    setPagePublished(p.published);
                    setPageModal(true);
                  }}
                  style={{ flex: 1 }}
                />
                <TouchableOpacity
                  onPress={() => deletePage(p)}
                  style={[styles.iconBtn, { borderColor: palette.destructive }]}
                >
                  <Trash2 size={15} color={palette.destructive} />
                </TouchableOpacity>
              </View>
            </Card>
          ))}
        </>
      ) : null}

      {section === 'faqs' ? (
        <>
          <AppButton
            title="Add FAQ"
            icon={<Plus size={15} color={palette.primaryForeground} />}
            onPress={() => {
              setEditFaq(null);
              setFaqQ('');
              setFaqA('');
              setFaqPos(String(faqs.length));
              setFaqPublished(true);
              setFaqModal(true);
            }}
          />
          {faqs.map((f) => (
            <Card key={f.id}>
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                  {f.question}
                </Text>
                <Badge label={f.published ? 'LIVE' : 'HIDDEN'} tone={f.published ? 'success' : 'neutral'} />
              </View>
              <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }} numberOfLines={3}>
                {f.answer}
              </Text>
              <View style={styles.actionsRow}>
                <AppButton
                  title="Edit"
                  variant="outline"
                  icon={<Edit2 size={14} color={palette.primary} />}
                  onPress={() => {
                    setEditFaq(f);
                    setFaqQ(f.question);
                    setFaqA(f.answer);
                    setFaqPos(String(f.position));
                    setFaqPublished(f.published);
                    setFaqModal(true);
                  }}
                  style={{ flex: 1 }}
                />
                <TouchableOpacity
                  onPress={() => deleteFaq(f)}
                  style={[styles.iconBtn, { borderColor: palette.destructive }]}
                >
                  <Trash2 size={15} color={palette.destructive} />
                </TouchableOpacity>
              </View>
            </Card>
          ))}
        </>
      ) : null}

      {section === 'settings' && settings ? (
        <Card>
          <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Site settings</Text>
          <AppInput
            label="SEO title"
            value={settings.seoTitle}
            onChangeText={(seoTitle) => setSettings({ ...settings, seoTitle })}
          />
          <AppInput
            label="SEO description"
            value={settings.seoDescription}
            onChangeText={(seoDescription) => setSettings({ ...settings, seoDescription })}
            multiline
          />
          <AppInput
            label="Support email"
            value={settings.supportEmail}
            onChangeText={(supportEmail) => setSettings({ ...settings, supportEmail })}
            keyboardType="email-address"
          />
          <AppInput
            label="Support phone"
            value={settings.supportPhone}
            onChangeText={(supportPhone) => setSettings({ ...settings, supportPhone })}
            keyboardType="phone-pad"
          />
          <AppInput
            label="Address"
            value={settings.address}
            onChangeText={(address) => setSettings({ ...settings, address })}
            multiline
          />
          <AppInput
            label="OG preview image URL (https://)"
            value={settings.ogImageUrl}
            onChangeText={(ogImageUrl) => setSettings({ ...settings, ogImageUrl })}
          />
          <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>Default theme</Text>
          <View style={styles.chipsRow}>
            {THEME_PREFERENCES.map((tp: ThemePreference) => {
              const active = settings.defaultTheme === tp;
              return (
                <TouchableOpacity
                  key={tp}
                  onPress={() => setSettings({ ...settings, defaultTheme: tp })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active ? palette.primary : palette.muted,
                      borderColor: active ? palette.primary : palette.border,
                    },
                  ]}
                >
                  <Text style={{ color: active ? palette.primaryForeground : palette.foreground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                    {tp}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={styles.switchRow}>
            <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>Allow search engine indexing</Text>
            <Switch
              value={settings.allowIndexing}
              onValueChange={(allowIndexing) => setSettings({ ...settings, allowIndexing })}
            />
          </View>
          <AppButton title="Save settings" loading={saving} onPress={saveSiteSettings} />
        </Card>
      ) : null}

      {section === 'text' ? (
        <>
          <Card>
            <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Add / update UI text override</Text>
            <AppInput
              label="Message key (e.g. Footer.about)"
              value={ovrKey}
              onChangeText={setOvrKey}
            />
            <AppInput
              label="Override text"
              value={ovrVal}
              onChangeText={setOvrVal}
              multiline
              autoCapitalize="sentences"
            />
            <AppButton
              title="Save override"
              disabled={!ovrKey.trim() || !ovrVal.trim()}
              loading={saving}
              onPress={() => void saveOverride(ovrKey, ovrVal.trim())}
            />
          </Card>
          {overrides.map((o) => (
            <Card key={o.key}>
              <View style={styles.rowBetween}>
                <Text style={{ color: palette.primary, fontSize: 13, fontFamily: 'Inter_600SemiBold', flex: 1 }}>
                  {o.key}
                </Text>
                <TouchableOpacity onPress={() => void saveOverride(o.key, null)}>
                  <Text style={{ color: palette.destructive, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
                    Restore default
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>{o.value}</Text>
            </Card>
          ))}
        </>
      ) : null}

      {section === 'mail' && mail ? (
        <Card>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Mail size={16} color={palette.primary} />
              <Text style={[styles.sectionTitle, { color: palette.foreground }]}>SMTP Status</Text>
            </View>
            <Badge label={mail.enabled ? 'ENABLED' : 'DISABLED'} tone={mail.enabled ? 'success' : 'accent'} />
          </View>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            Host: {mail.host ?? 'Not set'} · Port: {mail.port ?? '—'} · TLS: {mail.secure ? 'Yes' : 'No'}
          </Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            From: {mail.from ?? '—'}
          </Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 13 }}>
            APP_URL: {mail.appUrl ?? '—'}
          </Text>
          <AppInput
            label="Send test email to"
            value={testTo}
            onChangeText={setTestTo}
            keyboardType="email-address"
          />
          <AppButton
            title="Send test email"
            icon={<Send size={14} color={palette.primaryForeground} />}
            loading={saving}
            onPress={sendTestMail}
          />
        </Card>
      ) : null}

      <Modal visible={pageModal} animationType="slide" onRequestClose={() => setPageModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>{editPage ? 'Edit page' : 'New page'}</Text>
            <TouchableOpacity onPress={() => setPageModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <AppInput label="Slug *" value={pageSlug} onChangeText={setPageSlug} placeholder="privacy" />
            <AppInput label="Title *" value={pageTitle} onChangeText={setPageTitle} autoCapitalize="sentences" />
            <AppInput label="Markdown body *" value={pageBody} onChangeText={setPageBody} multiline autoCapitalize="sentences" />
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>Published</Text>
              <Switch value={pagePublished} onValueChange={setPagePublished} />
            </View>
            <AppButton title="Save page" loading={saving} onPress={savePage} />
          </AppScrollView>
        </View>
      </Modal>

      <Modal visible={faqModal} animationType="slide" onRequestClose={() => setFaqModal(false)}>
        <View style={[styles.modalRoot, { backgroundColor: palette.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8 }]}>
          <AppBackdrop />
          <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
            <Text style={[styles.modalTitle, { color: palette.foreground }]}>{editFaq ? 'Edit FAQ' : 'Add FAQ'}</Text>
            <TouchableOpacity onPress={() => setFaqModal(false)} style={{ padding: 8 }}>
              <X size={20} color={palette.foreground} />
            </TouchableOpacity>
          </View>
          <AppScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
            <AppInput label="Question *" value={faqQ} onChangeText={setFaqQ} autoCapitalize="sentences" />
            <AppInput label="Answer *" value={faqA} onChangeText={setFaqA} multiline autoCapitalize="sentences" />
            <AppInput label="Position" value={faqPos} onChangeText={setFaqPos} keyboardType="number-pad" />
            <View style={styles.switchRow}>
              <Text style={{ color: palette.foreground, fontFamily: 'Inter_400Regular', fontSize: 14 }}>Published</Text>
              <Switch value={faqPublished} onValueChange={setFaqPublished} />
            </View>
            <AppButton title="Save FAQ" loading={saving} onPress={saveFaq} />
          </AppScrollView>
        </View>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipsScroll: { flexGrow: 0, flexShrink: 0 },
  chipsRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: { borderWidth: 1, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 7 },
  sectionTitle: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalTitle: { fontSize: 18, fontFamily: 'Inter_700Bold' },
  modalBody: { padding: 16, gap: 14, paddingBottom: 40 },
});
