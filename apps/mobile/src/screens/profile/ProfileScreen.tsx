import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import {
  ChevronRight,
  CreditCard,
  FileText,
  Heart,
  HelpCircle,
  KeyRound,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Shield,
  Sun,
  UserCog,
} from 'lucide-react-native';
import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppButton, Badge, Card, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { useAuth } from '../../context/AuthContext';
import { type ThemePreference, useThemePreference } from '../../context/ThemeContext';
import { MenuButton } from '../../navigation/AppDrawer';
import { type AppStackParamList } from '../../navigation/types';
import { useResponsive } from '../../theme/responsive';
import { fonts, radii, spacing, typography, usePalette } from '../../theme/tokens';

type Nav = NativeStackNavigationProp<AppStackParamList>;

interface RowItem {
  label: string;
  icon: React.ReactNode;
  onPress: () => void;
}

export function ProfileScreen() {
  const palette = usePalette();
  const { scaleFont } = useResponsive();
  const { preference, setPreference } = useThemePreference();
  const navigation = useNavigation<Nav>();
  const { user, signOut } = useAuth();

  const avatarUri = optionalFileUrl(user?.avatarAssetId);
  const initials = (user?.displayName ?? 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

  const accountRows: RowItem[] = [
    {
      label: 'Edit Profile & Photo',
      icon: <UserCog size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('EditProfile'),
    },
    {
      label: 'Saved Wishlist',
      icon: <Heart size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('Wishlist'),
    },
    {
      label: 'Payment History',
      icon: <CreditCard size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('PaymentsHistory'),
    },
    {
      label: 'Active Devices & Account',
      icon: <Shield size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('SecurityDevices'),
    },
    {
      label: 'Change Password',
      icon: <KeyRound size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('ChangePassword'),
    },
  ];

  // Admins read the support inbox rather than write to it, so they don't get
  // the Contact Support row. Learners and instructors keep it.
  const isAdmin = user?.role === 'ADMIN';

  // Instructor, admin and faculty links live in the navigation drawer (hamburger menu).
  const helpRows: RowItem[] = [
    ...(isAdmin
      ? []
      : [
          {
            label: 'Contact Support',
            icon: <Mail size={18} color={palette.primary} />,
            onPress: () => navigation.navigate('Contact'),
          },
        ]),
    {
      label: 'Frequently Asked Questions',
      icon: <HelpCircle size={18} color={palette.primary} />,
      onPress: () =>
        navigation.navigate('LegalFaq', { mode: 'faq', title: 'FAQs' }),
    },
    {
      label: 'Privacy Policy',
      icon: <FileText size={18} color={palette.primary} />,
      onPress: () =>
        navigation.navigate('LegalFaq', {
          mode: 'page',
          slug: 'privacy',
          title: 'Privacy Policy',
        }),
    },
    {
      label: 'Terms of Use',
      icon: <FileText size={18} color={palette.primary} />,
      onPress: () =>
        navigation.navigate('LegalFaq', {
          mode: 'page',
          slug: 'terms',
          title: 'Terms of Use',
        }),
    },
    {
      label: 'Refund Policy',
      icon: <FileText size={18} color={palette.primary} />,
      onPress: () =>
        navigation.navigate('LegalFaq', {
          mode: 'page',
          slug: 'refund',
          title: 'Refund Policy',
        }),
    },
  ];

  const renderGroup = (heading: string, rows: RowItem[]) => (
    <Card>
      <Text style={[styles.sectionTitle, { color: palette.foreground }]}>{heading}</Text>
      <View style={{ gap: 2 }}>
        {rows.map((row) => (
          <TouchableOpacity
            key={row.label}
            onPress={row.onPress}
            style={[styles.row, { borderBottomColor: palette.border }]}
          >
            <View style={styles.rowLeft}>
              {row.icon}
              <Text style={[styles.rowLabel, { color: palette.foreground }]}>{row.label}</Text>
            </View>
            <ChevronRight size={16} color={palette.mutedForeground} />
          </TouchableOpacity>
        ))}
      </View>
    </Card>
  );

  return (
    <Screen edges={['top', 'left', 'right']}>
      <View style={styles.titleRow}>
        <MenuButton />
        <Text style={[styles.screenTitle, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(22) }]}>
          Profile
        </Text>
      </View>

      <Card>
        <View style={styles.profileHeader}>
          {avatarUri ? (
            <Image source={{ uri: avatarUri }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatarFallback, { backgroundColor: palette.primaryLight }]}>
              <Text style={[styles.initials, { color: palette.primary }]}>{initials}</Text>
            </View>
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[styles.name, { color: palette.foreground }]}>
              {user?.displayName ?? 'Learner'}
            </Text>
            {user?.headline ? (
              <Text style={[styles.meta, { color: palette.mutedForeground }]}>
                {user.headline}
              </Text>
            ) : null}
            <Text style={[styles.meta, { color: palette.mutedForeground }]}>
              {user?.email ?? user?.phone ?? ''}
            </Text>
            <View style={styles.badges}>
              <Badge label={user?.role ?? 'LEARNER'} tone="primary" />
              {user?.learnerType ? (
                <Badge label={user.learnerType.replace('_', ' ')} tone="neutral" />
              ) : null}
            </View>
          </View>
        </View>
      </Card>

      <Card>
        <Text style={[styles.sectionTitle, { color: palette.foreground }]}>Appearance</Text>
        <View style={styles.themeRow}>
          {(
            [
              ['system', 'System', Monitor],
              ['light', 'Light', Sun],
              ['dark', 'Dark', Moon],
            ] as [ThemePreference, string, typeof Sun][]
          ).map(([key, label, Icon]) => {
            const active = preference === key;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => setPreference(key)}
                style={[
                  styles.themeChip,
                  {
                    backgroundColor: active ? palette.primary : palette.muted,
                    borderColor: active ? palette.primary : palette.border,
                  },
                ]}
              >
                <Icon size={14} color={active ? palette.primaryForeground : palette.foreground} />
                <Text
                  style={{
                    color: active ? palette.primaryForeground : palette.foreground,
                    fontFamily: fonts.semibold,
                    fontSize: 13.5,
                  }}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Card>

      {renderGroup('Account & Security', accountRows)}
      {renderGroup('Help & Support', helpRows)}

      <AppButton
        title="Sign Out"
        variant="destructive"
        icon={<LogOut size={16} color={palette.destructiveForeground} />}
        onPress={() => void signOut()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screenTitle: {
    ...typography.pageTitle,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarFallback: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    fontFamily: fonts.bold,
    fontSize: 20,
  },
  name: {
    ...typography.heading,
  },
  meta: {
    ...typography.bodyMuted,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  sectionTitle: {
    ...typography.label,
    fontFamily: fonts.semibold,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 13,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    flexShrink: 1,
    paddingRight: spacing.xs,
  },
  rowLabel: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    flexShrink: 1,
  },
  themeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: 4,
  },
  themeChip: {
    flex: 1,
    minWidth: 84,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
});
