import {
  CertificateTemplateSchema,
  CoursePricingInputSchema,
  DEFAULT_CERTIFICATE_TEMPLATE,
  canEditCourse,
  ownsCourse,
  type CertificateTemplate,
  type InstructorCourse,
  type Signatory,
} from '@obgyn/types';
import * as ImagePicker from 'expo-image-picker';
import { Award, Image as ImageIcon, Plus, Trash2 } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { instructorApi, uploadInstructorFile } from '../../../api/instructor-endpoints';
import { AppButton, AppInput, Banner, Card } from '../../../components/ui';
import { usePalette } from '../../../theme/tokens';

export function PricingTab({
  course,
  locked,
  onCourseChange,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onCourseChange: (next: InstructorCourse) => void;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const owner = ownsCourse(course.myRole) && !locked;

  const [isFree, setIsFree] = useState(course.isFree);
  const [priceInr, setPriceInr] = useState(course.isFree ? '' : String(Math.round(course.pricePaise / 100)));
  const [discountInr, setDiscountInr] = useState(
    course.discountPricePaise !== null ? String(Math.round(course.discountPricePaise / 100)) : '',
  );
  const [certEnabled, setCertEnabled] = useState(course.certificateEnabled);
  const [certFeeInr, setCertFeeInr] = useState(
    course.certificateFeePaise !== null ? String(Math.round(course.certificateFeePaise / 100)) : '',
  );
  const [savingPrice, setSavingPrice] = useState(false);

  const savePricing = async () => {
    onError(null);
    onNotice(null);
    const pricePaise = isFree ? 0 : Math.round((Number(priceInr) || 0) * 100);
    const discountPaise =
      !isFree && discountInr.trim() !== '' ? Math.round((Number(discountInr) || 0) * 100) : null;
    const certFeePaise =
      certEnabled && certFeeInr.trim() !== '' ? Math.round((Number(certFeeInr) || 0) * 100) : null;

    const parsed = CoursePricingInputSchema.safeParse({
      isFree,
      pricePaise,
      discountPricePaise: discountPaise,
      certificateEnabled: certEnabled,
      certificateFeePaise: certFeePaise,
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Invalid pricing settings.');
      return;
    }

    setSavingPrice(true);
    try {
      const updated = await instructorApi.updatePricing(course.id, parsed.data);
      onCourseChange(updated);
      onNotice('Pricing saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save pricing.');
    } finally {
      setSavingPrice(false);
    }
  };

  return (
    <Card>
      <Text style={[styles.heading, { color: palette.foreground }]}>Course pricing</Text>
      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>This course is free</Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>Learners can enroll without paying.</Text>
        </View>
        <Switch value={isFree} onValueChange={setIsFree} disabled={!owner} />
      </View>

      {course.isFree && !isFree ? (
        <Banner
          tone="primary"
          message="Learners who joined while this course was free will lose access until they purchase it (their progress is preserved)."
        />
      ) : null}

      {!isFree ? (
        <>
          <AppInput
            label="Price (₹) *"
            value={priceInr}
            onChangeText={setPriceInr}
            keyboardType="decimal-pad"
            placeholder="1499"
          />
          <AppInput
            label="Discount price (₹, optional)"
            value={discountInr}
            onChangeText={setDiscountInr}
            keyboardType="decimal-pad"
            placeholder="999"
            helper="Shown with the original price struck through."
          />
        </>
      ) : null}

      <View style={styles.switchRow}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: palette.foreground, fontSize: 14, fontFamily: 'Inter_600SemiBold' }}>Certificate of completion</Text>
          <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
            Learners receive a certificate after completing every lesson.
          </Text>
        </View>
        <Switch value={certEnabled} onValueChange={setCertEnabled} disabled={!owner} />
      </View>
      {certEnabled && isFree ? (
        <AppInput
          label="Certificate fee (₹, optional)"
          value={certFeeInr}
          onChangeText={setCertFeeInr}
          keyboardType="decimal-pad"
          placeholder="0"
          helper="Only for free courses: learners pay this fee to claim their certificate."
        />
      ) : null}
      {owner ? (
        <AppButton title="Save pricing" loading={savingPrice} onPress={() => void savePricing()} />
      ) : (
        <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12 }}>
          Only the course owner can change pricing while unlocked.
        </Text>
      )}
    </Card>
  );
}

export function CertificateDesignTab({
  course,
  locked,
  onNotice,
  onError,
}: {
  course: InstructorCourse;
  locked: boolean;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
}) {
  const palette = usePalette();
  const editable = canEditCourse(course.myRole) && !locked;
  const [tpl, setTpl] = useState<CertificateTemplate>(DEFAULT_CERTIFICATE_TEMPLATE);
  const [savingTpl, setSavingTpl] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  useEffect(() => {
    void instructorApi.certificateTemplate(course.id).then(setTpl).catch(() => undefined);
  }, [course.id]);

  const uploadLogo = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      onError('Photo library permission is needed to upload a logo.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setUploadingLogo(true);
    try {
      const id = await uploadInstructorFile({
        uri: asset.uri,
        fileName: asset.fileName ?? 'logo.png',
        mimeType: asset.mimeType ?? 'image/png',
        sizeBytes: asset.fileSize ?? 1,
        kind: 'IMAGE',
        deidentified: true,
      });
      setTpl((prev) => ({ ...prev, logoAssetId: id }));
      onNotice('Certificate logo uploaded. Tap Save certificate design.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const saveTemplate = async () => {
    onError(null);
    onNotice(null);
    const parsed = CertificateTemplateSchema.safeParse({
      ...tpl,
      issuerName: tpl.issuerName?.trim() || null,
      issuerTagline: tpl.issuerTagline?.trim() || null,
      footerNote: tpl.footerNote?.trim() || null,
      signatories: tpl.signatories.filter((s) => s.name.trim()),
    });
    if (!parsed.success) {
      onError(parsed.error.issues[0]?.message ?? 'Invalid certificate template.');
      return;
    }
    setSavingTpl(true);
    try {
      setTpl(await instructorApi.saveCertificateTemplate(course.id, parsed.data));
      onNotice('Certificate design saved.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save certificate design.');
    } finally {
      setSavingTpl(false);
    }
  };

  const addSignatory = () => {
    if (tpl.signatories.length >= 3) return;
    const next: Signatory = { name: '', designation: '', signatureAssetId: null };
    setTpl((prev) => ({ ...prev, signatories: [...prev.signatories, next] }));
  };

  return (
    <Card>
      <View style={styles.rowBetween}>
        <View style={styles.rowIcon}>
          <Award size={16} color={palette.primary} />
          <Text style={[styles.heading, { color: palette.foreground }]}>Certificate design</Text>
        </View>
        {editable ? (
          <AppButton
            title={uploadingLogo ? 'Uploading…' : tpl.logoAssetId ? 'Replace logo' : 'Upload logo'}
            variant="secondary"
            icon={<ImageIcon size={14} color={palette.primary} />}
            loading={uploadingLogo}
            onPress={() => void uploadLogo()}
          />
        ) : null}
      </View>

      <Text style={{ color: palette.mutedForeground, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 18 }}>
        Placeholders available: {'{learnerName}'}, {'{courseTitle}'}, {'{issuedDate}'}, {'{serial}'}.
      </Text>

      {!course.certificateEnabled ? (
        <Banner
          tone="primary"
          message="Certificates are currently switched off in Pricing. Switch certificates on there to issue them to learners."
        />
      ) : null}

      <AppInput
        label="Heading"
        value={tpl.heading}
        onChangeText={(heading) => setTpl({ ...tpl, heading })}
        autoCapitalize="words"
      />
      <AppInput
        label="Line before the name"
        value={tpl.preamble}
        onChangeText={(preamble) => setTpl({ ...tpl, preamble })}
        autoCapitalize="sentences"
      />
      <AppInput
        label="Line after the name"
        value={tpl.body}
        onChangeText={(body) => setTpl({ ...tpl, body })}
        multiline
        autoCapitalize="sentences"
      />
      <AppInput
        label="Issued by"
        value={tpl.issuerName ?? ''}
        onChangeText={(v) => setTpl({ ...tpl, issuerName: v || null })}
        autoCapitalize="words"
      />
      <AppInput
        label="Issuer tagline"
        value={tpl.issuerTagline ?? ''}
        onChangeText={(v) => setTpl({ ...tpl, issuerTagline: v || null })}
        autoCapitalize="sentences"
      />
      <AppInput
        label="Accent colour (hex)"
        value={tpl.accentColor}
        onChangeText={(accentColor) => setTpl({ ...tpl, accentColor })}
        placeholder="#5a5bb5"
      />
      <AppInput
        label="Footer note (optional)"
        value={tpl.footerNote ?? ''}
        onChangeText={(v) => setTpl({ ...tpl, footerNote: v || null })}
        autoCapitalize="sentences"
      />

      <View style={styles.rowBetween}>
        <Text style={{ color: palette.foreground, fontSize: 13, fontFamily: 'Inter_600SemiBold' }}>
          Signatories ({tpl.signatories.length}/3)
        </Text>
        {editable && tpl.signatories.length < 3 ? (
          <AppButton
            title="Add signatory"
            variant="outline"
            icon={<Plus size={13} color={palette.primary} />}
            onPress={addSignatory}
          />
        ) : null}
      </View>

      {tpl.signatories.map((sig, i) => (
        <View key={i} style={[styles.sigBox, { borderColor: palette.border }]}>
          <View style={styles.rowBetween}>
            <Text style={{ color: palette.mutedForeground, fontSize: 12, fontFamily: 'Inter_600SemiBold' }}>
              Signatory {i + 1}
            </Text>
            {editable ? (
              <TouchableOpacity
                onPress={() =>
                  setTpl((prev) => ({
                    ...prev,
                    signatories: prev.signatories.filter((_, idx) => idx !== i),
                  }))
                }
              >
                <Trash2 size={14} color={palette.destructive} />
              </TouchableOpacity>
            ) : null}
          </View>
          <AppInput
            label="Name"
            value={sig.name}
            onChangeText={(name) =>
              setTpl((prev) => ({
                ...prev,
                signatories: prev.signatories.map((s, idx) => (idx === i ? { ...s, name } : s)),
              }))
            }
            autoCapitalize="words"
          />
          <AppInput
            label="Designation"
            value={sig.designation}
            onChangeText={(designation) =>
              setTpl((prev) => ({
                ...prev,
                signatories: prev.signatories.map((s, idx) => (idx === i ? { ...s, designation } : s)),
              }))
            }
            autoCapitalize="sentences"
          />
        </View>
      ))}

      {editable ? (
        <AppButton title="Save certificate design" loading={savingTpl} onPress={() => void saveTemplate()} />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  sigBox: { borderWidth: 1, borderRadius: 12, padding: 10, gap: 8 },
});
