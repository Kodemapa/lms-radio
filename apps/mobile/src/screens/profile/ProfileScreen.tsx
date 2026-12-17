import { type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useNavigation } from '@react-navigation/native';
import {
  Activity,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  CreditCard,
  FileText,
  FolderTree,
  GraduationCap,
  Heart,
  HelpCircle,
  Inbox,
  KeyRound,
  Layers,
  LogOut,
  Mail,
  MessageSquare,
  Monitor,
  Moon,
  Radio,
  Shield,
  ShieldCheck,
  Sun,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react-native';
import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppButton, Badge, Card, Screen } from '../../components/ui';
import { optionalFileUrl } from '../../config/env';
import { useAuth } from '../../context/AuthContext';
import { type ThemePreference, useThemePreference } from '../../context/ThemeContext';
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

  const instructorRows: RowItem[] = [
    {
      label: 'Instructor Studio (Dashboard)',
      icon: <Layers size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorHome'),
    },
    {
      label: 'Courses & Create Course',
      icon: <GraduationCap size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorCourses'),
    },
    {
      label: 'Submissions to Grade',
      icon: <CheckSquare size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorSubmissions'),
    },
    {
      label: 'Learner Reviews',
      icon: <MessageSquare size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorReviews'),
    },
    {
      label: 'Live Classes Studio',
      icon: <Radio size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('InstructorLiveClasses'),
    },
  ];

  const adminRows: RowItem[] = [
    {
      label: 'Admin Console (Dashboard)',
      icon: <ShieldCheck size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminHome'),
    },
    {
      label: 'Users & Add Instructor',
      icon: <UserPlus size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminUsers'),
    },
    {
      label: 'Instructor Applications',
      icon: <GraduationCap size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminApplications'),
    },
    {
      label: 'Course Review Queue',
      icon: <CheckCircle2 size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminCourseReview'),
    },
    {
      label: 'Categories & Form Fields',
      icon: <FolderTree size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminCategories'),
    },
    {
      label: 'Contact Inbox',
      icon: <Inbox size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminMessages'),
    },
    {
      label: 'CMS, FAQs, Settings & Mail',
      icon: <FileText size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminContent'),
    },
    {
      label: 'Audit Log & CSV Exports',
      icon: <Activity size={18} color={palette.accentDeep} />,
      onPress: () => navigation.navigate('AdminAudit'),
    },
  ];

  const exploreRows: RowItem[] = [
    {
      label: 'Faculty & Instructors',
      icon: <Users size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('Instructors'),
    },
    {
      label: 'Become an Instructor',
      icon: <GraduationCap size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('BecomeInstructor'),
    },
    {
      label: 'Contact Support',
      icon: <Mail size={18} color={palette.primary} />,
      onPress: () => navigation.navigate('Contact'),
    },
  ];

  const helpRows: RowItem[] = [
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
      <Text style={[styles.screenTitle, { color: palette.foreground, fontFamily: 'Inter_700Bold', fontSize: scaleFont(22) }]}>
        Profile
      </Text>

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

      {(user?.role === 'FACULTY' || user?.role === 'ADMIN')
        ? renderGroup('Instructor Studio', instructorRows)
        : null}
      {user?.role === 'ADMIN' ? renderGroup('Admin Console', adminRows) : null}
      {renderGroup('Account & Security', accountRows)}
      {renderGroup('Faculty & Support', exploreRows)}
      {renderGroup('Help & Legal', helpRows)}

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
