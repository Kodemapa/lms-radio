import {
  ApplicationFieldSchema,
  CategoryTreeSchema,
  CertificatePublicSchema,
  CheckpointResultSchema,
  ContentPageSchema,
  CourseDetailSchema,
  CourseListResponseSchema,
  DeviceSchema,
  EntrancePaperSchema,
  EntranceResultSchema,
  EntranceStatusSchema,
  FaqSchema,
  InstructorApplicationSchema,
  LearnerReportSchema,
  LiveActiveQuizSchema,
  LiveClassListSchema,
  LiveClassroomSchema,
  LiveClassroomStateSchema,
  LiveJoinSchema,
  LiveQuizPaperSchema,
  LiveRegistrationInfoSchema,
  MyCourseSchema,
  MyExamsSchema,
  MyPaymentListSchema,
  MySubmissionSchema,
  NotificationListSchema,
  OtpRequestResponseSchema,
  PaymentConfigSchema,
  PlaybackSchema,
  PlayerLessonDetailSchema,
  PlayerOutlineSchema,
  PublicInstructorSchema,
  QuizResultSchema,
  ReviewListSchema,
  SignedMediaUrlSchema,
  SiteSettingsSchema,
  StandardApplicationFieldSchema,
  TokenPairSchema,
  UploadTicketSchema,
  UserProfileSchema,
  type ApplicationField,
  type AssignmentSubmit,
  type CategoryNode,
  type CertificatePublic,
  type ChangePassword,
  type CheckpointResult,
  type ContactMessageInput,
  type ContentPage,
  type CourseDetail,
  type CourseListResponse,
  type CourseSort,
  type Device,
  type EntrancePaper,
  type EntranceResult,
  type EntranceStatus,
  type Faq,
  type InstructorApplication,
  type InstructorApplicationInput,
  type LearnerReport,
  type LiveClassList,
  type LiveClassroom,
  type LiveClassroomState,
  type LiveJoin,
  type LiveQuizPaper,
  type LiveRegistrationInfo,
  type MyCourse,
  type MyExams,
  type MyPayment,
  type MySubmission,
  type NotificationList,
  type OtpChannel,
  type OtpRequest,
  type OtpRequestResponse,
  type PasswordLogin,
  type PasswordReset,
  type PaymentConfig,
  type Playback,
  type PlayerLessonDetail,
  type PlayerOutline,
  type ProgressUpdate,
  type PublicInstructor,
  type QuizResult,
  type ReviewInput,
  type ReviewList,
  type SignedMediaUrl,
  type Signup,
  type SiteSettings,
  type StandardApplicationField,
  type TokenPair,
  type UpdateProfile,
  type UploadKind,
  type UploadTicket,
  type UserProfile,
} from '@obgyn/types';
import { z } from 'zod';
import { API_URL } from '../config/env';
import { loadTokens } from './auth-storage';
import { ApiError, apiRequest, refreshTokensShared } from './client';

export const authApi = {
  login: (body: PasswordLogin): Promise<TokenPair> =>
    apiRequest('/auth/login', { method: 'POST', body, auth: false, schema: TokenPairSchema }),

  requestOtp: (body: OtpRequest): Promise<OtpRequestResponse> =>
    apiRequest('/auth/otp/request', { method: 'POST', body, auth: false, schema: OtpRequestResponseSchema }),

  verifyOtp: (body: {
    challengeId: string;
    code: string;
    deviceId: string;
    deviceLabel?: string;
  }): Promise<TokenPair> =>
    apiRequest('/auth/otp/verify', { method: 'POST', body, auth: false, schema: TokenPairSchema }),

  signup: (body: Signup): Promise<TokenPair> =>
    apiRequest('/auth/signup', { method: 'POST', body, auth: false, schema: TokenPairSchema }),

  forgotPassword: (target: string): Promise<OtpRequestResponse> =>
    apiRequest('/auth/password/forgot', {
      method: 'POST',
      body: { target },
      auth: false,
      schema: OtpRequestResponseSchema,
    }),

  resetPassword: (body: PasswordReset): Promise<void> =>
    apiRequest('/auth/password/reset', { method: 'POST', body, auth: false }),

  requestPasswordChangeOtp: (channel: OtpChannel): Promise<OtpRequestResponse> =>
    apiRequest('/auth/password/otp/request', {
      method: 'POST',
      body: { channel },
      schema: OtpRequestResponseSchema,
    }),

  changePassword: (body: ChangePassword): Promise<void> =>
    apiRequest('/auth/password', { method: 'POST', body }),

  checkSession: (): Promise<void> => apiRequest('/auth/session'),

  logout: (): Promise<void> => apiRequest('/auth/logout', { method: 'POST' }),
};

export const userApi = {
  me: (): Promise<UserProfile> => apiRequest('/users/me', { schema: UserProfileSchema }),

  updateProfile: (body: UpdateProfile): Promise<UserProfile> =>
    apiRequest('/users/me', { method: 'PATCH', body, schema: UserProfileSchema }),

  deleteAccount: (): Promise<void> => apiRequest('/users/me', { method: 'DELETE' }),

  devices: (): Promise<Device[]> => apiRequest('/users/me/devices', { schema: z.array(DeviceSchema) }),

  revokeDevice: (id: string): Promise<void> =>
    apiRequest(`/users/me/devices/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  myLearning: (): Promise<MyCourse[]> =>
    apiRequest('/users/me/learning', { schema: z.array(MyCourseSchema) }),

  wishlist: (): Promise<CourseListResponse['items']> =>
    apiRequest('/users/me/wishlist', { schema: CourseListResponseSchema.shape.items }),

  wishlistIds: (): Promise<string[]> =>
    apiRequest('/users/me/wishlist/ids', { schema: z.array(z.string().uuid()) }),

  addToWishlist: (courseId: string): Promise<void> =>
    apiRequest(`/users/me/wishlist/${encodeURIComponent(courseId)}`, { method: 'PUT' }),

  removeFromWishlist: (courseId: string): Promise<void> =>
    apiRequest(`/users/me/wishlist/${encodeURIComponent(courseId)}`, { method: 'DELETE' }),

  myPayments: async (): Promise<MyPayment[]> => {
    const res = await apiRequest('/users/me/payments', { schema: MyPaymentListSchema });
    return res.items;
  },
};

export const catalogueApi = {
  categories: (): Promise<CategoryNode[]> =>
    apiRequest('/categories', { auth: false, schema: CategoryTreeSchema }),

  courses: (params: {
    search?: string;
    category?: string;
    level?: string;
    price?: 'free' | 'paid';
    sort?: CourseSort;
    instructor?: string;
    page?: number;
    pageSize?: number;
  }): Promise<CourseListResponse> => {
    const qs = new URLSearchParams();
    if (params.search) qs.set('q', params.search);
    if (params.category) qs.set('category', params.category);
    if (params.level) qs.set('level', params.level);
    if (params.price) qs.set('price', params.price);
    if (params.sort) qs.set('sort', params.sort);
    if (params.instructor) qs.set('instructor', params.instructor);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    const query = qs.toString();
    return apiRequest(`/courses${query ? `?${query}` : ''}`, {
      auth: false,
      schema: CourseListResponseSchema,
    });
  },

  courseDetail: (slug: string): Promise<CourseDetail> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}`, { auth: false, schema: CourseDetailSchema }),

  enrollmentStatus: (slug: string): Promise<{ enrolled: boolean; paymentRequired: boolean }> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/enrollment`, {
      schema: z.object({ enrolled: z.boolean(), paymentRequired: z.boolean().default(false) }),
    }),

  enrollFree: (slug: string): Promise<void> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/enroll`, { method: 'POST' }),

  reviews: (slug: string): Promise<ReviewList> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/reviews`, { schema: ReviewListSchema }),

  saveReview: (slug: string, body: ReviewInput): Promise<void> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/review`, { method: 'PUT', body }),

  deleteReview: (slug: string): Promise<void> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/review`, { method: 'DELETE' }),

  paymentConfig: (): Promise<PaymentConfig> =>
    apiRequest('/payments/config', { auth: false, schema: PaymentConfigSchema }),

  openLiveClasses: (slug: string): Promise<LiveClassList> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/live-classes`, {
      auth: false,
      schema: LiveClassListSchema,
    }),
};

export const learningApi = {
  entranceStatus: (slug: string): Promise<EntranceStatus> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/entrance`, { schema: EntranceStatusSchema }),

  startEntrance: (slug: string): Promise<EntrancePaper> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/entrance/attempts`, {
      method: 'POST',
      schema: EntrancePaperSchema,
    }),

  submitEntrance: (
    slug: string,
    attemptId: string,
    answers: Record<string, number[]>,
  ): Promise<EntranceResult> =>
    apiRequest(`/courses/${encodeURIComponent(slug)}/entrance/attempts/${encodeURIComponent(attemptId)}`, {
      method: 'POST',
      body: { answers },
      schema: EntranceResultSchema,
    }),

  outline: (slug: string): Promise<PlayerOutline> =>
    apiRequest(`/learn/courses/${encodeURIComponent(slug)}`, { schema: PlayerOutlineSchema }),

  lesson: (lessonId: string): Promise<PlayerLessonDetail> =>
    apiRequest(`/learn/lessons/${encodeURIComponent(lessonId)}`, { schema: PlayerLessonDetailSchema }),

  updateProgress: (lessonId: string, body: ProgressUpdate): Promise<void> =>
    apiRequest(`/learn/lessons/${encodeURIComponent(lessonId)}/progress`, { method: 'PUT', body }),

  skipLesson: (lessonId: string): Promise<void> =>
    apiRequest(`/learn/lessons/${encodeURIComponent(lessonId)}/skip`, { method: 'POST' }),

  answerCheckpoint: (
    lessonId: string,
    questionId: string,
    optionIds: string[],
  ): Promise<CheckpointResult> =>
    apiRequest(
      `/learn/lessons/${encodeURIComponent(lessonId)}/checkpoints/${encodeURIComponent(questionId)}`,
      { method: 'POST', body: { optionIds }, schema: CheckpointResultSchema },
    ),

  submitQuiz: (lessonId: string, answers: Record<string, string[]>): Promise<QuizResult> =>
    apiRequest(`/learn/lessons/${encodeURIComponent(lessonId)}/quiz`, {
      method: 'POST',
      body: { answers },
      schema: QuizResultSchema,
    }),

  submitAssignment: (lessonId: string, body: AssignmentSubmit): Promise<MySubmission> =>
    apiRequest(`/learn/lessons/${encodeURIComponent(lessonId)}/assignment`, {
      method: 'PUT',
      body,
      schema: MySubmissionSchema,
    }),

  claimCertificate: (slug: string): Promise<{ serial: string }> =>
    apiRequest(`/learn/courses/${encodeURIComponent(slug)}/certificate`, {
      method: 'POST',
      schema: z.object({ serial: z.string() }),
    }),

  certificatePublic: (serial: string): Promise<CertificatePublic> =>
    apiRequest(`/certificates/${encodeURIComponent(serial)}`, {
      auth: false,
      schema: CertificatePublicSchema,
    }),

  courseReport: (slug: string): Promise<LearnerReport> =>
    apiRequest(`/learn/courses/${encodeURIComponent(slug)}/report`, { schema: LearnerReportSchema }),

  myExams: (): Promise<MyExams> => apiRequest('/learn/exams', { schema: MyExamsSchema }),
};

export const mediaApi = {
  signedUrl: (assetId: string): Promise<SignedMediaUrl> =>
    apiRequest(`/media/${encodeURIComponent(assetId)}/url`, { schema: SignedMediaUrlSchema }),

  playback: (assetId: string): Promise<Playback> =>
    apiRequest(`/media/${encodeURIComponent(assetId)}/playback`, { schema: PlaybackSchema }),
};

export const liveApi = {
  mine: (): Promise<LiveClassList> => apiRequest('/learn/live-classes', { schema: LiveClassListSchema }),

  forLesson: (lessonId: string): Promise<LiveClassList> =>
    apiRequest(`/learn/lessons/${encodeURIComponent(lessonId)}/live-classes`, {
      schema: LiveClassListSchema,
    }),

  registrationInfo: (id: string): Promise<LiveRegistrationInfo> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/registration`, {
      schema: LiveRegistrationInfoSchema,
    }),

  register: (id: string, answers: Record<string, unknown>): Promise<LiveRegistrationInfo> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/registration`, {
      method: 'PUT',
      body: { answers },
      schema: LiveRegistrationInfoSchema,
    }),

  unregister: (id: string): Promise<void> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/registration`, { method: 'DELETE' }),

  classroom: (id: string): Promise<LiveClassroom> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}`, { schema: LiveClassroomSchema }),

  join: (id: string): Promise<LiveJoin> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/join`, {
      method: 'POST',
      schema: LiveJoinSchema,
    }),

  state: (id: string, since: number | null, waitMs: number, signal?: AbortSignal): Promise<LiveClassroomState> => {
    const qs = new URLSearchParams();
    if (since !== null) qs.set('since', String(since));
    if (waitMs > 0) qs.set('wait', String(waitMs));
    return apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/state?${qs.toString()}`, {
      schema: LiveClassroomStateSchema,
      timeoutMs: waitMs + 10_000,
      signal,
    });
  },

  heartbeat: (id: string, inMeeting: boolean): Promise<{ status: string; version: number }> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/heartbeat`, {
      method: 'POST',
      body: { inMeeting },
      schema: z.object({ status: z.string(), version: z.number().int() }),
    }),

  leave: (id: string): Promise<void> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/leave`, { method: 'POST' }),

  mockEvent: (id: string, event: 'joined' | 'left'): Promise<void> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/mock-event`, {
      method: 'POST',
      body: { event },
    }),

  askQuestion: (id: string, text: string): Promise<void> =>
    apiRequest(`/learn/live-classes/${encodeURIComponent(id)}/questions`, {
      method: 'POST',
      body: { text },
    }),

  /** Edit my own message (the API refuses anyone else's). */
  editQuestion: (questionId: string, text: string): Promise<void> =>
    apiRequest(`/learn/live-questions/${encodeURIComponent(questionId)}`, {
      method: 'PATCH',
      body: { text },
    }),

  quizPaper: (launchId: string): Promise<LiveQuizPaper> =>
    apiRequest(`/learn/quiz-launches/${encodeURIComponent(launchId)}`, {
      schema: LiveQuizPaperSchema,
    }),

  submitQuiz: (launchId: string, answers: Record<string, string[]>): Promise<QuizResult> =>
    apiRequest(`/learn/quiz-launches/${encodeURIComponent(launchId)}/submit`, {
      method: 'POST',
      body: { answers },
      schema: QuizResultSchema,
    }),
};

export const notificationsApi = {
  list: (): Promise<NotificationList> =>
    apiRequest('/notifications', { schema: NotificationListSchema }),

  unreadCount: async (): Promise<number> => {
    const res = await apiRequest('/notifications/unread-count', {
      schema: z.object({ unreadCount: z.number().int().nonnegative() }),
    });
    return res.unreadCount;
  },

  markAllRead: (): Promise<void> => apiRequest('/notifications/read-all', { method: 'POST' }),

  markRead: (id: string): Promise<void> =>
    apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' }),
};

export const contentApi = {
  page: (slug: string): Promise<ContentPage> =>
    apiRequest(`/content/pages/${encodeURIComponent(slug)}?locale=en`, {
      auth: false,
      schema: ContentPageSchema,
    }),

  faqs: (): Promise<Faq[]> =>
    apiRequest('/content/faqs?locale=en', { auth: false, schema: z.array(FaqSchema) }),

  settings: (): Promise<SiteSettings> =>
    apiRequest('/content/settings', { auth: false, schema: SiteSettingsSchema }),

  submitContact: (body: ContactMessageInput): Promise<void> =>
    apiRequest('/content/contact?locale=en', { auth: false, method: 'POST', body }),
};

export const instructorsApi = {
  list: (): Promise<PublicInstructor[]> =>
    apiRequest('/instructors', { auth: false, schema: z.array(PublicInstructorSchema) }),

  detail: (id: string): Promise<PublicInstructor> =>
    apiRequest(`/instructors/${encodeURIComponent(id)}`, {
      auth: false,
      schema: PublicInstructorSchema,
    }),
};

export const applicationsApi = {
  standardFields: (): Promise<StandardApplicationField[]> =>
    apiRequest('/instructor-applications/standard-fields', {
      schema: z.array(StandardApplicationFieldSchema),
    }),

  fields: (): Promise<ApplicationField[]> =>
    apiRequest('/instructor-applications/fields', { schema: z.array(ApplicationFieldSchema) }),

  mine: async (): Promise<InstructorApplication | null> => {
    try {
      return await apiRequest('/instructor-applications/me', { schema: InstructorApplicationSchema });
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null;
      throw err;
    }
  },

  apply: (body: InstructorApplicationInput): Promise<InstructorApplication> =>
    apiRequest('/instructor-applications', {
      method: 'POST',
      body,
      schema: InstructorApplicationSchema,
    }),
};

export async function uploadLearnerFile(params: {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: UploadKind;
  deidentified: boolean;
  purpose?: 'AVATAR';
}): Promise<string> {
  const ticket: UploadTicket = await apiRequest('/uploads', {
    method: 'POST',
    body: {
      kind: params.kind,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      fileName: params.fileName,
      deidentified: params.deidentified,
      ...(params.purpose ? { purpose: params.purpose } : {}),
    },
    schema: UploadTicketSchema,
  });

  const fileRes = await fetch(params.uri);
  const blob = await fileRes.blob();

  let uploaded = false;
  try {
    const putRes = await fetch(ticket.uploadUrl, {
      method: ticket.method,
      headers: { ...ticket.headers, 'Content-Type': params.mimeType },
      body: blob,
    });
    uploaded = putRes.ok;
  } catch {
    uploaded = false;
  }

  if (!uploaded) {
    let tokens = await loadTokens();
    if (!tokens) throw new ApiError(401, 'Not signed in');
    const doChunkPut = (token: string) =>
      fetch(`${API_URL}/uploads/${encodeURIComponent(ticket.assetId)}/content?offset=0`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/octet-stream',
        },
        body: blob,
      });

    let chunkRes = await doChunkPut(tokens.accessToken);
    if (chunkRes.status === 401) {
      const refreshed = await refreshTokensShared();
      if (refreshed) {
        tokens = refreshed;
        chunkRes = await doChunkPut(tokens.accessToken);
      }
    }
    if (!chunkRes.ok) {
      throw new ApiError(chunkRes.status, 'Failed to upload file bytes');
    }
  }

  await apiRequest(`/uploads/${encodeURIComponent(ticket.assetId)}/complete`, {
    method: 'POST',
    body: {},
  });

  return ticket.assetId;
}

export { LiveActiveQuizSchema };
