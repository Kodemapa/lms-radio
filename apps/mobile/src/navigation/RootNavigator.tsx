import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { BookOpen, Home, Radio, User } from 'lucide-react-native';
import React, { useCallback, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../context/AuthContext';
import { ForgotPasswordScreen } from '../screens/auth/ForgotPasswordScreen';
import { AdminApplicationFieldsScreen } from '../screens/admin/AdminApplicationFieldsScreen';
import { AdminApplicationsScreen } from '../screens/admin/AdminApplicationsScreen';
import { AdminAuditScreen } from '../screens/admin/AdminAuditScreen';
import { AdminCategoriesScreen } from '../screens/admin/AdminCategoriesScreen';
import { AdminContentScreen } from '../screens/admin/AdminContentScreen';
import { AdminCourseReviewScreen } from '../screens/admin/AdminCourseReviewScreen';
import { AdminHomeScreen } from '../screens/admin/AdminHomeScreen';
import { AdminMediaScreen } from '../screens/admin/AdminMediaScreen';
import { AdminMessagesScreen } from '../screens/admin/AdminMessagesScreen';
import { AdminReviewsScreen } from '../screens/admin/AdminReviewsScreen';
import { AdminUserDetailScreen } from '../screens/admin/AdminUserDetailScreen';
import { AdminUsersScreen } from '../screens/admin/AdminUsersScreen';
import { LoginScreen } from '../screens/auth/LoginScreen';
import { OtpLoginScreen } from '../screens/auth/OtpLoginScreen';
import { SignupScreen } from '../screens/auth/SignupScreen';
import { SplashScreenView } from '../screens/auth/SplashScreen';
import { CatalogueScreen } from '../screens/courses/CatalogueScreen';
import { CourseDetailScreen } from '../screens/courses/CourseDetailScreen';
import { EntranceTestScreen } from '../screens/courses/EntranceTestScreen';
import { WishlistScreen } from '../screens/courses/WishlistScreen';
import { DashboardScreen } from '../screens/dashboard/DashboardScreen';
import { NotificationsScreen } from '../screens/dashboard/NotificationsScreen';
import { BecomeInstructorScreen } from '../screens/instructors/BecomeInstructorScreen';
import { InstructorDetailScreen } from '../screens/instructors/InstructorDetailScreen';
import { InstructorsScreen } from '../screens/instructors/InstructorsScreen';
import { InstructorCourseEditorScreen } from '../screens/instructor/InstructorCourseEditorScreen';
import { InstructorCoursesScreen } from '../screens/instructor/InstructorCoursesScreen';
import { InstructorHomeScreen } from '../screens/instructor/InstructorHomeScreen';
import { InstructorImagingCaseScreen } from '../screens/instructor/InstructorImagingCaseScreen';
import { InstructorLessonQuestionsScreen } from '../screens/instructor/InstructorLessonQuestionsScreen';
import { InstructorLiveClassesScreen } from '../screens/instructor/InstructorLiveClassesScreen';
import { InstructorProctorScreen } from '../screens/instructor/InstructorProctorScreen';
import { InstructorReviewsScreen } from '../screens/instructor/InstructorReviewsScreen';
import { InstructorStudentReportScreen } from '../screens/instructor/InstructorStudentReportScreen';
import { InstructorSubmissionsScreen } from '../screens/instructor/InstructorSubmissionsScreen';
import { LiveClassListScreen } from '../screens/live/LiveClassListScreen';
import { LiveClassroomScreen } from '../screens/live/LiveClassroomScreen';
import { LiveQuizScreen } from '../screens/live/LiveQuizScreen';
import { LiveRegistrationScreen } from '../screens/live/LiveRegistrationScreen';
import { CertificateScreen } from '../screens/player/CertificateScreen';
import { CourseOutlineScreen } from '../screens/player/CourseOutlineScreen';
import { LessonPlayerScreen } from '../screens/player/LessonPlayerScreen';
import { ChangePasswordScreen } from '../screens/profile/ChangePasswordScreen';
import { ContactScreen } from '../screens/profile/ContactScreen';
import { EditProfileScreen } from '../screens/profile/EditProfileScreen';
import { LegalFaqScreen } from '../screens/profile/LegalFaqScreen';
import { PaymentsHistoryScreen } from '../screens/profile/PaymentsHistoryScreen';
import { ProfileScreen } from '../screens/profile/ProfileScreen';
import { SecurityDevicesScreen } from '../screens/profile/SecurityDevicesScreen';
import { CourseProgressReportScreen } from '../screens/progress/CourseProgressReportScreen';
import { fonts, usePalette } from '../theme/tokens';
import { LiveAlertsWatcher } from '../notifications/LiveAlertsWatcher';
import { AppDrawerProvider } from './AppDrawer';
import {
  type AppStackParamList,
  type AuthStackParamList,
  type MainTabParamList,
} from './types';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

/** Lets the drawer (which sits outside any screen) navigate and see the focused route. */
const navigationRef = createNavigationContainerRef<AppStackParamList>();

function MainTabsNavigator() {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarAllowFontScaling: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.mutedForeground,
        tabBarLabelStyle: {
          fontFamily: fonts.medium,
          fontSize: 11.5,
          lineHeight: 15,
        },
        tabBarStyle: {
          backgroundColor: palette.card,
          borderTopColor: palette.border,
          borderTopWidth: 1,
          height: 60 + insets.bottom,
          paddingBottom: Math.max(insets.bottom, 6),
          paddingTop: 6,
          elevation: 0,
        },
      }}
    >
      <Tab.Screen
        name="DashboardTab"
        component={DashboardScreen}
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Home size={size - 1} strokeWidth={1.85} color={color} />,
        }}
      />
      <Tab.Screen
        name="CoursesTab"
        component={CatalogueScreen}
        options={{
          title: 'Courses',
          tabBarIcon: ({ color, size }) => <BookOpen size={size - 1} strokeWidth={1.85} color={color} />,
        }}
      />
      <Tab.Screen
        name="LiveTab"
        component={LiveClassListScreen}
        options={{
          title: 'Live',
          tabBarIcon: ({ color, size }) => <Radio size={size - 1} strokeWidth={1.85} color={color} />,
        }}
      />
      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => <User size={size - 1} strokeWidth={1.85} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function RootNavigator() {
  const { status, user } = useAuth();
  const palette = usePalette();
  const [currentRoute, setCurrentRoute] = useState<string | undefined>(undefined);
  const trackRoute = useCallback(() => {
    setCurrentRoute(navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined);
  }, []);

  if (status === 'loading') {
    return <SplashScreenView />;
  }

  const navTheme = palette.dark
    ? {
        ...DarkTheme,
        colors: {
          ...DarkTheme.colors,
          background: palette.background,
          card: palette.card,
          text: palette.foreground,
          border: palette.border,
          primary: palette.primary,
        },
      }
    : {
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: palette.background,
          card: palette.card,
          text: palette.foreground,
          border: palette.border,
          primary: palette.primary,
        },
      };

  const stackOptions = {
    headerStyle: { backgroundColor: palette.card },
    headerTintColor: palette.foreground,
    headerShadowVisible: false,
    headerTitleStyle: {
      fontFamily: fonts.semibold,
      fontSize: 17,
    },
    headerBackButtonDisplayMode: 'minimal' as const,
  };

  return (
    <NavigationContainer
      theme={navTheme}
      ref={navigationRef}
      onReady={trackRoute}
      onStateChange={trackRoute}
    >
      {status === 'unauthenticated' ? (
        <AuthStack.Navigator screenOptions={stackOptions}>
          <AuthStack.Screen
            name="Login"
            component={LoginScreen}
            options={{ headerShown: false }}
          />
          <AuthStack.Screen
            name="OtpLogin"
            component={OtpLoginScreen}
            options={{ title: 'Sign In with OTP' }}
          />
          <AuthStack.Screen
            name="Signup"
            component={SignupScreen}
            options={{ title: 'Create Account' }}
          />
          <AuthStack.Screen
            name="ForgotPassword"
            component={ForgotPasswordScreen}
            options={{ title: 'Reset Password' }}
          />
        </AuthStack.Navigator>
      ) : (
        <AppDrawerProvider navigationRef={navigationRef} currentRoute={currentRoute}>
          <AppStack.Navigator screenOptions={stackOptions}>
            <AppStack.Screen
              name="MainTabs"
              component={MainTabsNavigator}
              options={{ headerShown: false }}
            />
            <AppStack.Screen
              name="Notifications"
              component={NotificationsScreen}
              options={{ title: 'Notifications' }}
            />
            <AppStack.Screen
              name="Wishlist"
              component={WishlistScreen}
              options={{ title: 'Wishlist' }}
            />
            <AppStack.Screen
              name="CourseDetail"
              component={CourseDetailScreen}
              options={{ title: 'Course Details' }}
            />
            <AppStack.Screen
              name="Instructors"
              component={InstructorsScreen}
              options={{ title: 'Faculty & Instructors' }}
            />
            <AppStack.Screen
              name="InstructorDetail"
              component={InstructorDetailScreen}
              options={{ title: 'Instructor Profile' }}
            />
            <AppStack.Screen
              name="BecomeInstructor"
              component={BecomeInstructorScreen}
              options={{ title: 'Become an Instructor' }}
            />
            <AppStack.Screen
              name="Contact"
              component={ContactScreen}
              options={{ title: 'Contact Support' }}
            />
            <AppStack.Screen
              name="EntranceTest"
              component={EntranceTestScreen}
              options={{ title: 'Entrance Test' }}
            />
            <AppStack.Screen
              name="CourseOutline"
              component={CourseOutlineScreen}
              options={{ title: 'Curriculum' }}
            />
            <AppStack.Screen
              name="LessonPlayer"
              component={LessonPlayerScreen}
              options={{ title: 'Lesson' }}
            />
            <AppStack.Screen
              name="CourseProgressReport"
              component={CourseProgressReportScreen}
              options={{ title: 'Learning Progress' }}
            />
            <AppStack.Screen
              name="Certificate"
              component={CertificateScreen}
              options={{ title: 'Certificate' }}
            />
            <AppStack.Screen
              name="LiveRegistration"
              component={LiveRegistrationScreen}
              options={{ title: 'Class Registration' }}
            />
            <AppStack.Screen
              name="LiveClassroom"
              component={LiveClassroomScreen}
              options={{ title: 'Live Classroom' }}
            />
            <AppStack.Screen
              name="LiveQuiz"
              component={LiveQuizScreen}
              options={{ title: 'Live Quiz' }}
            />
            <AppStack.Screen
              name="EditProfile"
              component={EditProfileScreen}
              options={{ title: 'Edit Profile' }}
            />
            <AppStack.Screen
              name="SecurityDevices"
              component={SecurityDevicesScreen}
              options={{ title: 'Devices & Security' }}
            />
            <AppStack.Screen
              name="ChangePassword"
              component={ChangePasswordScreen}
              options={{ title: 'Change Password' }}
            />
            <AppStack.Screen
              name="PaymentsHistory"
              component={PaymentsHistoryScreen}
              options={{ title: 'Payment History' }}
            />
            <AppStack.Screen
              name="LegalFaq"
              component={LegalFaqScreen}
              options={{ title: 'Information' }}
            />
            <AppStack.Screen
              name="AdminHome"
              component={AdminHomeScreen}
              options={{ title: 'Admin Console' }}
            />
            <AppStack.Screen
              name="AdminUsers"
              component={AdminUsersScreen}
              options={{ title: 'Users & Instructors' }}
            />
            <AppStack.Screen
              name="AdminUserDetail"
              component={AdminUserDetailScreen}
              options={{ title: 'User Details' }}
            />
            <AppStack.Screen
              name="AdminApplications"
              component={AdminApplicationsScreen}
              options={{ title: 'Instructor Applications' }}
            />
            <AppStack.Screen
              name="AdminCourseReview"
              component={AdminCourseReviewScreen}
              options={{ title: 'Course Review' }}
            />
            <AppStack.Screen
              name="AdminReviews"
              component={AdminReviewsScreen}
              options={{ title: 'Reported Reviews' }}
            />
            <AppStack.Screen
              name="AdminCategories"
              component={AdminCategoriesScreen}
              options={{ title: 'Categories' }}
            />
            <AppStack.Screen
              name="AdminApplicationFields"
              component={AdminApplicationFieldsScreen}
              options={{ title: 'Application Form Fields' }}
            />
            <AppStack.Screen
              name="AdminMedia"
              component={AdminMediaScreen}
              options={{ title: 'DRM Video Packaging' }}
            />
            <AppStack.Screen
              name="AdminContent"
              component={AdminContentScreen}
              options={{ title: 'CMS, Settings & Mail' }}
            />
            <AppStack.Screen
              name="AdminMessages"
              component={AdminMessagesScreen}
              options={{ title: 'Contact Inbox' }}
            />
            <AppStack.Screen
              name="AdminAudit"
              component={AdminAuditScreen}
              options={{ title: 'Audit Log & CSV Exports' }}
            />
            <AppStack.Screen
              name="InstructorHome"
              component={InstructorHomeScreen}
              options={{ title: 'Instructor Studio' }}
            />
            <AppStack.Screen
              name="InstructorCourses"
              component={InstructorCoursesScreen}
              options={{ title: 'My Courses' }}
            />
            <AppStack.Screen
              name="InstructorCourseEditor"
              component={InstructorCourseEditorScreen}
              options={{ title: 'Course Studio' }}
            />
            <AppStack.Screen
              name="InstructorLessonQuestions"
              component={InstructorLessonQuestionsScreen}
              options={{ title: 'Lesson Questions' }}
            />
            <AppStack.Screen
              name="InstructorImagingCase"
              component={InstructorImagingCaseScreen}
              options={{ title: 'DICOM Imaging Case' }}
            />
            <AppStack.Screen
              name="InstructorSubmissions"
              component={InstructorSubmissionsScreen}
              options={{ title: 'Submissions to Grade' }}
            />
            <AppStack.Screen
              name="InstructorReviews"
              component={InstructorReviewsScreen}
              options={{ title: 'Learner Reviews' }}
            />
            <AppStack.Screen
              name="InstructorLiveClasses"
              component={InstructorLiveClassesScreen}
              options={{ title: 'Live Classes Studio' }}
            />
            <AppStack.Screen
              name="InstructorProctor"
              component={InstructorProctorScreen}
              options={{ title: 'Exam Proctor Console' }}
            />
            <AppStack.Screen
              name="InstructorStudentReport"
              component={InstructorStudentReportScreen}
              options={{ title: 'Student Progress' }}
            />
          </AppStack.Navigator>
          {user ? (
            <LiveAlertsWatcher
              userId={user.id}
              onOpen={({ liveClassId, classTitle }) => {
                if (navigationRef.isReady()) {
                  navigationRef.navigate('LiveClassroom', { liveClassId, title: classTitle });
                }
              }}
            />
          ) : null}
        </AppDrawerProvider>
      )}
    </NavigationContainer>
  );
}
