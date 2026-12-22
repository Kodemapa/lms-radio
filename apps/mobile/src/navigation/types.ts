import { type NavigatorScreenParams } from '@react-navigation/native';

export type AuthStackParamList = {
  Login: undefined;
  OtpLogin: undefined;
  Signup: undefined;
  ForgotPassword: undefined;
};

export type MainTabParamList = {
  DashboardTab: undefined;
  CoursesTab: { q?: string } | undefined;
  LiveTab: undefined;
  ProfileTab: undefined;
};

export type AppStackParamList = {
  MainTabs: NavigatorScreenParams<MainTabParamList> | undefined;
  Notifications: undefined;
  Wishlist: undefined;
  CourseDetail: { slug: string };
  Instructors: undefined;
  InstructorDetail: { id: string; name?: string };
  BecomeInstructor: undefined;
  Contact: undefined;
  EntranceTest: { slug: string; title: string };
  CourseOutline: { slug: string; title?: string };
  LessonPlayer: { lessonId: string; courseSlug: string; courseTitle: string };
  CourseProgressReport: { slug: string; title?: string };
  Certificate: { serial: string };
  LiveRegistration: { liveClassId: string; title: string };
  LiveClassroom: { liveClassId: string; title: string };
  LiveQuiz: { launchId: string; liveClassId: string };
  EditProfile: undefined;
  SecurityDevices: undefined;
  ChangePassword: undefined;
  PaymentsHistory: undefined;
  LegalFaq: { mode: 'faq' | 'page'; slug?: string; title: string };
  AdminHome: undefined;
  AdminUsers: undefined;
  AdminUserDetail: { id: string; name?: string };
  AdminApplications: undefined;
  AdminCourseReview: undefined;
  AdminReviews: undefined;
  AdminCategories: undefined;
  AdminApplicationFields: undefined;
  AdminMedia: undefined;
  AdminContent: undefined;
  AdminMessages: undefined;
  AdminAudit: undefined;
  InstructorHome: undefined;
  InstructorCourses: undefined;
  InstructorCourseEditor: {
    courseId: string;
    title?: string;
    initialTab?:
      | 'details'
      | 'curriculum'
      | 'bank'
      | 'entrance'
      | 'certDesign'
      | 'pricing'
      | 'publish'
      | 'live'
      | 'students'
      | 'reports'
      | 'analytics'
      | 'team'
      | 'trash';
  };
  InstructorLessonQuestions: {
    lessonId: string;
    courseId: string;
    lessonTitle: string;
    kind: 'VIDEO' | 'QUIZ';
  };
  InstructorImagingCase: {
    lessonId: string;
    courseId: string;
    lessonTitle: string;
  };
  InstructorSubmissions: undefined;
  InstructorReviews: undefined;
  /** `openSchedule` opens the schedule form as soon as the screen has loaded. */
  InstructorLiveClasses: { openSchedule?: boolean } | undefined;
  InstructorProctor: { lessonId: string; title?: string };
  InstructorStudentReport: { courseId: string; userId: string; studentName?: string };
};
