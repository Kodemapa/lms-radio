import { LEARNER_TYPES, type LearnerType } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { Camera } from 'lucide-react-native';
import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { uploadLearnerFile, userApi } from '../../api/endpoints';
import { SelectField, type SelectOption } from '../../components/SelectField';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { useAuth } from '../../context/AuthContext';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';
import { toast } from '../../components/Toast';

type Props = NativeStackScreenProps<AppStackParamList, 'EditProfile'>;

const LEARNER_TYPE_LABELS: Record<LearnerType, string> = {
  MBBS_STUDENT: 'MBBS Student',
  OBG_RESIDENT: 'OBG Resident',
  SONOLOGIST: 'Sonologist',
  NURSE_MIDWIFE: 'Nurse Midwife',
  FACULTY: 'Faculty',
  OTHER: 'Other',
};

const LEARNER_TYPE_OPTIONS: SelectOption<LearnerType>[] = LEARNER_TYPES.map((type) => ({
  value: type,
  label: LEARNER_TYPE_LABELS[type],
}));

export function EditProfileScreen({ navigation }: Props) {
  const palette = usePalette();
  const { user, refreshUser } = useAuth();

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [headline, setHeadline] = useState(user?.headline ?? '');
  const [learnerType, setLearnerType] = useState<LearnerType | null>(user?.learnerType ?? null);
  const [avatarAssetId, setAvatarAssetId] = useState<string | null>(user?.avatarAssetId ?? null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickAvatar = async () => {
    setError(null);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      setError('Photo library permission is required to choose a profile picture.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (res.canceled) return;
    const asset = res.assets[0];
    if (!asset) return;

    setUploadingPhoto(true);
    try {
      const assetId = await uploadLearnerFile({
        uri: asset.uri,
        fileName: asset.fileName ?? 'avatar.jpg',
        mimeType: asset.mimeType ?? 'image/jpeg',
        sizeBytes: asset.fileSize ?? 1,
        kind: 'IMAGE',
        deidentified: true,
        purpose: 'AVATAR',
      });
      setAvatarAssetId(assetId);
      toast.success('Photo uploaded. Tap Save Changes to update your profile.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = async () => {
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      setError('Display name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await userApi.updateProfile({
        displayName: trimmedName,
        headline: headline.trim(),
        ...(learnerType ? { learnerType } : {}),
        avatarAssetId,
      });
      await refreshUser();
      toast.success('Profile saved.');
      navigation.goBack();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const avatarUri = optionalFileUrl(avatarAssetId);

  return (
    <Screen>
      {error ? <Banner message={error} tone="destructive" /> : null}

      <Card>
        <View style={styles.avatarRow}>
          {avatarUri ? (
            <Image source={{ uri: avatarUri }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatarFallback, { backgroundColor: palette.primaryLight }]}>
              <Camera size={24} color={palette.primary} />
            </View>
          )}
          <View style={{ flex: 1, gap: spacing.xs }}>
            <AppButton
              title={avatarAssetId ? 'Change Photo' : 'Upload Photo'}
              variant="secondary"
              loading={uploadingPhoto}
              onPress={() => void pickAvatar()}
            />
            {avatarAssetId ? (
              <AppButton
                title="Remove Photo"
                variant="ghost"
                onPress={() => setAvatarAssetId(null)}
              />
            ) : null}
          </View>
        </View>
      </Card>

      <Card>
        <AppInput
          label="Full Name"
          value={displayName}
          onChangeText={setDisplayName}
          autoCapitalize="words"
          placeholder="Dr. Ananya Sharma"
        />
        <AppInput
          label="Headline / Specialty"
          value={headline}
          onChangeText={setHeadline}
          autoCapitalize="sentences"
          placeholder="Resident in OB-GYN & Fetal Medicine"
        />

        {/* Professional background only: this never changes the account's role or access. */}
        <SelectField
          label="Role / Background"
          placeholder="Select role / background"
          value={learnerType}
          options={LEARNER_TYPE_OPTIONS}
          onSelect={setLearnerType}
        />

        <AppButton title="Save Changes" loading={saving} onPress={() => void handleSave()} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  avatarFallback: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
