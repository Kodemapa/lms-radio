import { type Role } from '@obgyn/types';
import { type NavigationContainerRefWithCurrent } from '@react-navigation/native';
import {
  Activity,
  Bell,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  FileText,
  Film,
  FolderTree,
  GraduationCap,
  Heart,
  Home,
  Inbox,
  Layers,
  Mail,
  Menu,
  MessageSquare,
  Radio,
  ShieldCheck,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppScrollView } from '../components/AppScrollView';
import { optionalFileUrl } from '../config/env';
import { useAuth } from '../context/AuthContext';
import { fonts, radii, softShadowStyle, spacing, typography, usePalette } from '../theme/tokens';
import { type AppStackParamList, type MainTabParamList } from './types';

/**
 * Left-side navigation drawer for the signed-in app, opened from the hamburger button in
 * each tab's header. It only links to existing screens; what a role sees mirrors the
 * options the Profile tab and Home shortcuts offered before, and the API still enforces
 * authorisation on every screen.
 */

type Target =
  | { tab: keyof MainTabParamList }
  | {
      [K in keyof AppStackParamList]: { screen: K; params?: AppStackParamList[K] };
    }[keyof AppStackParamList];

interface DrawerItem {
  label: string;
  Icon: LucideIcon;
  target: Target;
  /** Route names (tab or stack) for which this item shows as active. */
  activeOn: string[];
}

interface DrawerSection {
  title: string;
  accent?: boolean;
  items: DrawerItem[];
}

function sectionsFor(role: Role | undefined): DrawerSection[] {
  const staff = role === 'FACULTY' || role === 'ADMIN';
  const sections: DrawerSection[] = [
    {
      title: 'Learn',
      items: [
        { label: 'Home', Icon: Home, target: { tab: 'DashboardTab' }, activeOn: ['DashboardTab'] },
        {
          label: 'Course catalogue',
          Icon: BookOpen,
          target: { tab: 'CoursesTab' },
          activeOn: ['CoursesTab', 'CourseDetail'],
        },
        {
          label: 'Live classes',
          Icon: Radio,
          target: { tab: 'LiveTab' },
          activeOn: ['LiveTab', 'LiveClassroom', 'LiveRegistration', 'LiveQuiz'],
        },
        { label: 'Wishlist', Icon: Heart, target: { screen: 'Wishlist' }, activeOn: ['Wishlist'] },
        {
          label: 'Notifications',
          Icon: Bell,
          target: { screen: 'Notifications' },
          activeOn: ['Notifications'],
        },
      ],
    },
  ];

  if (staff) {
    const isAdmin = role === 'ADMIN';
    sections.push({
      // Admins keep the course tools but not the Instructor Studio dashboard itself;
      // the screen and route still exist for instructors.
      title: isAdmin ? 'Courses & teaching' : 'Instructor studio',
      items: [
        ...(isAdmin
          ? []
          : [
              {
                label: 'Studio dashboard',
                Icon: Layers,
                target: { screen: 'InstructorHome' } as const,
                activeOn: ['InstructorHome'],
              },
            ]),
        {
          label: 'My courses & create course',
          Icon: GraduationCap,
          target: { screen: 'InstructorCourses' },
          activeOn: [
            'InstructorCourses',
            'InstructorCourseEditor',
            'InstructorLessonQuestions',
            'InstructorImagingCase',
            'InstructorStudentReport',
            'InstructorProctor',
          ],
        },
        {
          label: 'Submissions to grade',
          Icon: CheckSquare,
          target: { screen: 'InstructorSubmissions' },
          activeOn: ['InstructorSubmissions'],
        },
        {
          label: 'Learner reviews',
          Icon: MessageSquare,
          target: { screen: 'InstructorReviews' },
          activeOn: ['InstructorReviews'],
        },
        {
          label: 'Live classes studio',
          Icon: Radio,
          target: { screen: 'InstructorLiveClasses' },
          activeOn: ['InstructorLiveClasses'],
        },
      ],
    });
  }

  if (role === 'ADMIN') {
    sections.push({
      title: 'Administration',
      accent: true,
      items: [
        {
          label: 'Admin console',
          Icon: ShieldCheck,
          target: { screen: 'AdminHome' },
          activeOn: ['AdminHome'],
        },
        {
          label: 'Users & add instructor',
          Icon: UserPlus,
          target: { screen: 'AdminUsers' },
          activeOn: ['AdminUsers', 'AdminUserDetail'],
        },
        {
          label: 'Instructor applications',
          Icon: GraduationCap,
          target: { screen: 'AdminApplications' },
          activeOn: ['AdminApplications'],
        },
        {
          label: 'Course review',
          Icon: CheckCircle2,
          target: { screen: 'AdminCourseReview' },
          activeOn: ['AdminCourseReview'],
        },
        {
          label: 'Categories & form fields',
          Icon: FolderTree,
          target: { screen: 'AdminCategories' },
          activeOn: ['AdminCategories', 'AdminApplicationFields'],
        },
        {
          label: 'Video packaging',
          Icon: Film,
          target: { screen: 'AdminMedia' },
          activeOn: ['AdminMedia'],
        },
        {
          label: 'Contact inbox',
          Icon: Inbox,
          target: { screen: 'AdminMessages' },
          activeOn: ['AdminMessages'],
        },
        {
          label: 'CMS, settings & mail',
          Icon: FileText,
          target: { screen: 'AdminContent' },
          activeOn: ['AdminContent'],
        },
        {
          label: 'Audit log & exports',
          Icon: Activity,
          target: { screen: 'AdminAudit' },
          activeOn: ['AdminAudit'],
        },
      ],
    });
  }

  sections.push({
    title: 'Faculty & support',
    items: [
      {
        label: 'Faculty & instructors',
        Icon: Users,
        target: { screen: 'Instructors' },
        activeOn: ['Instructors', 'InstructorDetail'],
      },
      // Staff already teach; the application form is for learners.
      ...(staff
        ? []
        : [
            {
              label: 'Teach with us',
              Icon: GraduationCap,
              target: { screen: 'BecomeInstructor' } as Target,
              activeOn: ['BecomeInstructor'],
            },
          ]),
      // Admins read the support inbox (Administration → Contact inbox) rather than write to it,
      // matching the Profile screen. Learners and instructors keep this link.
      ...(role === 'ADMIN'
        ? []
        : [
            {
              label: 'Contact support',
              Icon: Mail,
              target: { screen: 'Contact' } as Target,
              activeOn: ['Contact'],
            },
          ]),
    ],
  });

  return sections;
}

interface DrawerApi {
  open: () => void;
  close: () => void;
}

const DrawerContext = createContext<DrawerApi | null>(null);

export function useAppDrawer(): DrawerApi | null {
  return useContext(DrawerContext);
}

const ANIMATION_MS = 240;

export function AppDrawerProvider({
  navigationRef,
  currentRoute,
  children,
}: {
  navigationRef: NavigationContainerRefWithCurrent<AppStackParamList>;
  currentRoute: string | undefined;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  const open = useCallback(() => {
    setVisible(true);
    Animated.timing(progress, {
      toValue: 1,
      duration: ANIMATION_MS,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [progress]);

  const close = useCallback(
    (after?: () => void) => {
      Animated.timing(progress, {
        toValue: 0,
        duration: ANIMATION_MS - 40,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(() => {
        setVisible(false);
        after?.();
      });
    },
    [progress],
  );

  // Android back closes the drawer instead of leaving the screen.
  useEffect(() => {
    if (!visible) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [visible, close]);

  const go = useCallback(
    (target: Target) => {
      close();
      if (!navigationRef.isReady()) return;
      // Navigate while the drawer slides out so the new screen is ready when it's gone.
      if ('tab' in target) {
        navigationRef.navigate('MainTabs', { screen: target.tab });
      } else {
        (navigationRef.navigate as (screen: string, params?: object) => void)(
          target.screen,
          target.params,
        );
      }
    },
    [close, navigationRef],
  );

  const api = useMemo<DrawerApi>(() => ({ open, close: () => close() }), [open, close]);

  return (
    <DrawerContext.Provider value={api}>
      {children}
      {visible ? (
        <DrawerPanel
          progress={progress}
          currentRoute={currentRoute}
          onClose={() => close()}
          onGo={go}
        />
      ) : null}
    </DrawerContext.Provider>
  );
}

function DrawerPanel({
  progress,
  currentRoute,
  onClose,
  onGo,
}: {
  progress: Animated.Value;
  currentRoute: string | undefined;
  onClose: () => void;
  onGo: (target: Target) => void;
}) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  const panelWidth = Math.min(320, Math.round(width * 0.84));
  const sections = useMemo(() => sectionsFor(user?.role), [user?.role]);

  const avatarUri = optionalFileUrl(user?.avatarAssetId);
  const initials = (user?.displayName ?? 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  const roleLabel =
    user?.role === 'ADMIN' ? 'Administrator' : user?.role === 'FACULTY' ? 'Instructor' : 'Learner';

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: 'rgba(16, 10, 24, 0.55)', opacity: progress },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />
      </Animated.View>

      <Animated.View
        style={[
          styles.panel,
          softShadowStyle(palette, true),
          {
            width: panelWidth,
            backgroundColor: palette.card,
            borderRightColor: palette.border,
            paddingTop: insets.top + spacing.sm,
            paddingBottom: insets.bottom,
            transform: [
              {
                translateX: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [-panelWidth - 24, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View style={styles.panelHeader}>
          <TouchableOpacity
            style={styles.userRow}
            activeOpacity={0.8}
            onPress={() => onGo({ tab: 'ProfileTab' })}
            accessibilityRole="button"
            accessibilityLabel="Open profile"
          >
            {avatarUri ? (
              <Image source={{ uri: avatarUri }} style={styles.avatar} />
            ) : (
              <View style={[styles.avatar, { backgroundColor: palette.primaryLight }]}>
                <Text style={[styles.initials, { color: palette.primary }]}>{initials}</Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.userName, { color: palette.foreground }]} numberOfLines={1}>
                {user?.displayName ?? 'Learner'}
              </Text>
              <Text style={[styles.userRole, { color: palette.mutedForeground }]} numberOfLines={1}>
                {roleLabel} · View profile
              </Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            hitSlop={8}
            style={[styles.closeBtn, { borderColor: palette.border }]}
          >
            <X size={18} color={palette.foreground} />
          </TouchableOpacity>
        </View>

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        <AppScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
          {sections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text
                style={[
                  styles.sectionTitle,
                  { color: section.accent ? palette.accentDeep : palette.mutedForeground },
                ]}
              >
                {section.title}
              </Text>
              {section.items.map((item) => {
                const active = currentRoute ? item.activeOn.includes(currentRoute) : false;
                const tint = active
                  ? palette.primary
                  : section.accent
                    ? palette.accentDeep
                    : palette.foreground;
                return (
                  <TouchableOpacity
                    key={item.label}
                    onPress={() => onGo(item.target)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={[styles.item, active && { backgroundColor: palette.primaryLight }]}
                  >
                    <item.Icon size={19} color={tint} strokeWidth={active ? 2.2 : 1.9} />
                    <Text
                      style={[
                        styles.itemLabel,
                        { color: active ? palette.primary : palette.foreground },
                        active && { fontFamily: fonts.semibold },
                      ]}
                      numberOfLines={1}
                    >
                      {item.label}
                    </Text>
                    {active ? (
                      <View style={[styles.activeDot, { backgroundColor: palette.primary }]} />
                    ) : (
                      <ChevronRight size={15} color={palette.mutedForeground} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </AppScrollView>
      </Animated.View>
    </View>
  );
}

/** Hamburger button for the top-left of each tab's header. */
export function MenuButton() {
  const drawer = useAppDrawer();
  const palette = usePalette();
  if (!drawer) return null;
  return (
    <TouchableOpacity
      onPress={drawer.open}
      accessibilityRole="button"
      accessibilityLabel="Open navigation menu"
      hitSlop={6}
      style={[styles.menuBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
    >
      <Menu size={20} color={palette.foreground} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderTopRightRadius: radii.xl,
    borderBottomRightRadius: radii.xl,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  userRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minWidth: 0 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontFamily: fonts.bold, fontSize: 16 },
  userName: { ...typography.subheading },
  userRole: { ...typography.caption, marginTop: 1 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: spacing.md },
  list: {
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  section: { gap: 2 },
  sectionTitle: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    paddingBottom: 4,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 46,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
  },
  itemLabel: { flex: 1, fontFamily: fonts.medium, fontSize: 14.5 },
  activeDot: { width: 6, height: 6, borderRadius: 3 },
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
