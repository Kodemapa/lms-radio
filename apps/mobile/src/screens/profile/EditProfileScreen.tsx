import { LEARNER_TYPES, type LearnerType } from '@obgyn/types';
import { type NativeStackScreenProps } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { Camera } from 'lucide-react-native';
import React, { useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { uploadLearnerFile, userApi } from '../../api/endpoints';
import { AppButton, AppInput, Banner, Card, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { useAuth } from '../../context/AuthContext';
import { type AppStackParamList } from '../../navigation/types';
import { spacing, usePalette } from '../../theme/tokens';

type Props = NativeStackScreenProps<AppStackParamList, 'EditProfile'>;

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
  const [notice, setNotice] = useState<string | null>(null);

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
      setNotice('Photo uploaded. Tap Save Changes to update your profile.');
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
    setNotice(null);
    try {
      await userApi.updateProfile({
        displayName: trimmedName,
        headline: headline.trim(),
        ...(learnerType ? { learnerType } : {}),
        avatarAssetId,
      });
      await refreshUser();
      setNotice('Profile saved.');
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
      {notice ? <Banner message={notice} tone="success" /> : null}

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

        <View style={{ gap: spacing.xs }}>
          <Text style={[styles.label, { color: palette.foreground }]}>Role / Background</Text>
          <View style={styles.chips}>
            {LEARNER_TYPES.map((type) => {
              const selected = learnerType === type;
              return (
                <TouchableOpacity
                  key={type}
                  onPress={() => setLearnerType(type)}
                  style={[
                    styles.chip,
                    {
                      borderColor: selected ? palette.primary : palette.border,
                      backgroundColor: selected ? palette.primaryLight : palette.card,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: selected ? palette.primary : palette.foreground,
                      fontSize: 12,
                      fontFamily: 'Inter_600SemiBold',
                    }}
                  >
                    {type.replace('_', ' ')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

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
  label: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
});
