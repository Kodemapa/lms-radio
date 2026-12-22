import {
  AnnotationTermSchema,
  AssessmentReportSchema,
  AssessmentSummarySchema,
  AttemptDetailSchema,
  AttemptWorkingSchema,
  BankQuestionSchema,
  CertificateTemplateSchema,
  CollaboratorSchema,
  CourseAnalyticsSchema,
  CourseInvitationSchema,
  CourseStudentsSchema,
  DicomImageMetaSchema,
  EntranceSettingsSchema,
  ExamReportSchema,
  InstructorCourseRowSchema,
  InstructorCourseSchema,
  InstructorDashboardSchema,
  InstructorImagingCaseSchema,
  InstructorQuestionSchema,
  InstructorReviewSchema,
  InstructorSubmissionSchema,
  LearnerReportSchema,
  LiveActiveQuizSchema,
  LiveAttendanceReportSchema,
  LiveClassListSchema,
  LiveClassSummarySchema,
  ZoomLinkInfoSchema,
  type ZoomLinkInfo,
  LiveQuizChoicesSchema,
  LiveQuizResultsSchema,
  LiveRegistrationsReportSchema,
  ProctorDashboardSchema,
  QuestionTopicSchema,
  TrashItemSchema,
  UploadTicketSchema,
  type AnnotationTerm,
  type AssessmentKind,
  type AssessmentReport,
  type AssessmentSummary,
  type AttemptDetail,
  type AttemptWorking,
  type BankBulk,
  type BankQuestion,
  type BankQuestionInput,
  type BankQuestionSave,
  type CertificateTemplate,
  type ChapterInput,
  type Collaborator,
  type CollaboratorRole,
  type CourseAnalytics,
  type CourseDetailsInput,
  type CourseInvitation,
  type CoursePricingInput,
  type CourseStudents,
  type DicomImageMeta,
  type EntranceSettings,
  type ExamReport,
  type ExamReviewInput,
  type InstructorCourse,
  type InstructorCourseRow,
  type InstructorDashboard,
  type InstructorImagingCase,
  type InstructorQuestion,
  type InstructorReview,
  type InstructorSubmission,
  type LearnerReport,
  type LessonInput,
  type LiveActiveQuiz,
  type LiveAttendanceReport,
  type LiveClassInput,
  type LiveClassList,
  type LiveClassSummary,
  type LiveQuizChoices,
  type LiveQuizLaunchInput,
  type LiveQuizResults,
  type LiveRegistrationsReport,
  type ProctorDashboard,
  type QuestionInput,
  type QuestionTopic,
  type SubmissionReview,
  type TopicInput,
  type TrashItem,
  type UploadKind,
  type UploadTicket,
  type WorkingReview,
} from '@obgyn/types';
import { z } from 'zod';
import { API_URL } from '../config/env';
import { downloadAdminCsvText } from './admin-endpoints';
import { loadTokens } from './auth-storage';
import { ApiError, apiRequest, refreshTokensShared } from './client';

export async function uploadInstructorFile(params: {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: UploadKind;
  deidentified: boolean;
}): Promise<string> {
  const ticket: UploadTicket = await apiRequest('/instructor/uploads', {
    method: 'POST',
    body: {
      kind: params.kind,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      fileName: params.fileName,
      deidentified: params.deidentified,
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

  await apiRequest(`/instructor/uploads/${encodeURIComponent(ticket.assetId)}/complete`, {
    method: 'POST',
    body: {},
  });

  return ticket.assetId;
}

export const instructorApi = {
  // ---- Dashboard & Course Authoring ----------------------------------------
  dashboard: (): Promise<InstructorDashboard> =>
    apiRequest('/instructor/dashboard', { schema: InstructorDashboardSchema }),

  courses: (): Promise<InstructorCourseRow[]> =>
    apiRequest('/instructor/courses', { schema: z.array(InstructorCourseRowSchema) }),

  createCourse: (title: string): Promise<InstructorCourse> =>
    apiRequest('/instructor/courses', {
      method: 'POST',
      body: { title },
      schema: InstructorCourseSchema,
    }),

  course: (id: string): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(id)}`, {
      schema: InstructorCourseSchema,
    }),

  updateDetails: (id: string, body: CourseDetailsInput): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(id)}/details`, {
      method: 'PATCH',
      body,
      schema: InstructorCourseSchema,
    }),

  updatePricing: (id: string, body: CoursePricingInput): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(id)}/pricing`, {
      method: 'PATCH',
      body,
      schema: InstructorCourseSchema,
    }),

  submitCourse: (id: string): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(id)}/submit`, {
      method: 'POST',
      schema: InstructorCourseSchema,
    }),

  withdrawCourse: (id: string): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(id)}/withdraw`, {
      method: 'POST',
      schema: InstructorCourseSchema,
    }),

  deleteCourse: (id: string): Promise<void> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ---- Chapters, Lessons & Trash -------------------------------------------
  addChapter: (courseId: string, body: ChapterInput): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/chapters`, {
      method: 'POST',
      body,
      schema: InstructorCourseSchema,
    }),

  updateChapter: (chapterId: string, body: ChapterInput): Promise<InstructorCourse> =>
    apiRequest(`/instructor/chapters/${encodeURIComponent(chapterId)}`, {
      method: 'PATCH',
      body,
      schema: InstructorCourseSchema,
    }),

  deleteChapter: (chapterId: string): Promise<InstructorCourse> =>
    apiRequest(`/instructor/chapters/${encodeURIComponent(chapterId)}`, {
      method: 'DELETE',
      schema: InstructorCourseSchema,
    }),

  reorderChapters: (courseId: string, ids: string[]): Promise<InstructorCourse> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/chapters/reorder`, {
      method: 'POST',
      body: { ids },
      schema: InstructorCourseSchema,
    }),

  addLesson: (chapterId: string, body: LessonInput): Promise<InstructorCourse> =>
    apiRequest(`/instructor/chapters/${encodeURIComponent(chapterId)}/lessons`, {
      method: 'POST',
      body,
      schema: InstructorCourseSchema,
    }),

  updateLesson: (lessonId: string, body: LessonInput): Promise<InstructorCourse> =>
    apiRequest(`/instructor/lessons/${encodeURIComponent(lessonId)}`, {
      method: 'PATCH',
      body,
      schema: InstructorCourseSchema,
    }),

  deleteLesson: (lessonId: string): Promise<InstructorCourse> =>
    apiRequest(`/instructor/lessons/${encodeURIComponent(lessonId)}`, {
      method: 'DELETE',
      schema: InstructorCourseSchema,
    }),

  reorderLessons: (chapterId: string, ids: string[]): Promise<InstructorCourse> =>
    apiRequest(`/instructor/chapters/${encodeURIComponent(chapterId)}/lessons/reorder`, {
      method: 'POST',
      body: { ids },
      schema: InstructorCourseSchema,
    }),

  trash: (courseId: string): Promise<TrashItem[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/trash`, {
      schema: z.array(TrashItemSchema),
    }),

  restoreTrash: (kind: 'chapter' | 'lesson', id: string): Promise<InstructorCourse> =>
    apiRequest(`/instructor/trash/${kind}/${encodeURIComponent(id)}/restore`, {
      method: 'POST',
      schema: InstructorCourseSchema,
    }),

  purgeTrash: (kind: 'chapter' | 'lesson', id: string): Promise<void> =>
    apiRequest(`/instructor/trash/${kind}/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ---- Questions, Bank, Topics, Entrance & Certificate Template ------------
  questions: (lessonId: string): Promise<InstructorQuestion[]> =>
    apiRequest(`/instructor/lessons/${encodeURIComponent(lessonId)}/questions`, {
      schema: z.array(InstructorQuestionSchema),
    }),

  addQuestion: (lessonId: string, body: QuestionInput): Promise<InstructorQuestion[]> =>
    apiRequest(`/instructor/lessons/${encodeURIComponent(lessonId)}/questions`, {
      method: 'POST',
      body,
      schema: z.array(InstructorQuestionSchema),
    }),

  updateQuestion: (questionId: string, body: QuestionInput): Promise<InstructorQuestion[]> =>
    apiRequest(`/instructor/questions/${encodeURIComponent(questionId)}`, {
      method: 'PATCH',
      body,
      schema: z.array(InstructorQuestionSchema),
    }),

  deleteQuestion: (questionId: string): Promise<InstructorQuestion[]> =>
    apiRequest(`/instructor/questions/${encodeURIComponent(questionId)}`, {
      method: 'DELETE',
      schema: z.array(InstructorQuestionSchema),
    }),

  addQuestionsFromBank: (
    lessonId: string,
    bankQuestionIds: string[],
    atSec?: number | null,
  ): Promise<InstructorQuestion[]> =>
    apiRequest(`/instructor/lessons/${encodeURIComponent(lessonId)}/questions/from-bank`, {
      method: 'POST',
      body: { bankQuestionIds, ...(atSec !== undefined ? { atSec } : {}) },
      schema: z.array(InstructorQuestionSchema),
    }),

  bank: (courseId: string): Promise<BankQuestion[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/bank`, {
      schema: z.array(BankQuestionSchema),
    }),

  createBankQuestion: (courseId: string, body: BankQuestionSave): Promise<BankQuestion[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/bank`, {
      method: 'POST',
      body,
      schema: z.array(BankQuestionSchema),
    }),

  importBank: (courseId: string, questions: BankQuestionInput[]): Promise<BankQuestion[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/bank/import`, {
      method: 'POST',
      body: { questions },
      schema: z.array(BankQuestionSchema),
    }),

  updateBankQuestion: (id: string, body: BankQuestionSave): Promise<BankQuestion[]> =>
    apiRequest(`/instructor/bank/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: z.array(BankQuestionSchema),
    }),

  deleteBankQuestion: (id: string): Promise<BankQuestion[]> =>
    apiRequest(`/instructor/bank/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      schema: z.array(BankQuestionSchema),
    }),

  bulkBank: (courseId: string, body: BankBulk): Promise<BankQuestion[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/bank/bulk`, {
      method: 'POST',
      body,
      schema: z.array(BankQuestionSchema),
    }),

  topics: (courseId: string): Promise<QuestionTopic[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/topics`, {
      schema: z.array(QuestionTopicSchema),
    }),

  createTopic: (courseId: string, body: TopicInput): Promise<QuestionTopic[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/topics`, {
      method: 'POST',
      body,
      schema: z.array(QuestionTopicSchema),
    }),

  updateTopic: (topicId: string, body: TopicInput): Promise<QuestionTopic[]> =>
    apiRequest(`/instructor/topics/${encodeURIComponent(topicId)}`, {
      method: 'PATCH',
      body,
      schema: z.array(QuestionTopicSchema),
    }),

  deleteTopic: (topicId: string): Promise<QuestionTopic[]> =>
    apiRequest(`/instructor/topics/${encodeURIComponent(topicId)}`, {
      method: 'DELETE',
      schema: z.array(QuestionTopicSchema),
    }),

  reorderTopics: (courseId: string, ids: string[]): Promise<QuestionTopic[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/topics/order`, {
      method: 'PUT',
      body: { ids },
      schema: z.array(QuestionTopicSchema),
    }),

  entrance: (courseId: string): Promise<EntranceSettings & { poolSize: number }> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/entrance`, {
      schema: EntranceSettingsSchema.extend({ poolSize: z.number().int() }),
    }),

  saveEntrance: (
    courseId: string,
    body: EntranceSettings,
  ): Promise<EntranceSettings & { poolSize: number }> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/entrance`, {
      method: 'PUT',
      body,
      schema: EntranceSettingsSchema.extend({ poolSize: z.number().int() }),
    }),

  certificateTemplate: (courseId: string): Promise<CertificateTemplate> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/certificate-template`, {
      schema: CertificateTemplateSchema,
    }),

  saveCertificateTemplate: (
    courseId: string,
    body: CertificateTemplate,
  ): Promise<CertificateTemplate> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/certificate-template`, {
      method: 'PUT',
      body,
      schema: CertificateTemplateSchema,
    }),

  // ---- Co-instructors & Invitations ----------------------------------------
  collaborators: (courseId: string): Promise<Collaborator[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/collaborators`, {
      schema: z.array(CollaboratorSchema),
    }),

  inviteCollaborator: (
    courseId: string,
    email: string,
    role: CollaboratorRole,
  ): Promise<Collaborator[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/collaborators`, {
      method: 'POST',
      body: { email, role },
      schema: z.array(CollaboratorSchema),
    }),

  updateCollaboratorRole: (
    courseId: string,
    collaboratorId: string,
    role: CollaboratorRole,
  ): Promise<Collaborator[]> =>
    apiRequest(
      `/instructor/courses/${encodeURIComponent(courseId)}/collaborators/${encodeURIComponent(collaboratorId)}`,
      {
        method: 'PATCH',
        body: { role },
        schema: z.array(CollaboratorSchema),
      },
    ),

  removeCollaborator: (courseId: string, collaboratorId: string): Promise<void> =>
    apiRequest(
      `/instructor/courses/${encodeURIComponent(courseId)}/collaborators/${encodeURIComponent(collaboratorId)}`,
      { method: 'DELETE' },
    ),

  invitations: (): Promise<CourseInvitation[]> =>
    apiRequest('/instructor/invitations', { schema: z.array(CourseInvitationSchema) }),

  acceptInvitation: (id: string): Promise<void> =>
    apiRequest(`/instructor/invitations/${encodeURIComponent(id)}/accept`, { method: 'POST' }),

  declineInvitation: (id: string): Promise<void> =>
    apiRequest(`/instructor/invitations/${encodeURIComponent(id)}/decline`, { method: 'POST' }),

  // ---- Students, Analytics & Reports ---------------------------------------
  students: (
    courseId: string,
    params: { q?: string; sort?: string; page?: number; pageSize?: number },
  ): Promise<CourseStudents> => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.sort) qs.set('sort', params.sort);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    const q = qs.toString();
    return apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/students${q ? `?${q}` : ''}`, {
      schema: CourseStudentsSchema,
    });
  },

  studentsCsv: (courseId: string): Promise<string> =>
    downloadAdminCsvText(`/instructor/courses/${encodeURIComponent(courseId)}/students/export`),

  studentReport: (courseId: string, userId: string): Promise<LearnerReport> =>
    apiRequest(
      `/instructor/courses/${encodeURIComponent(courseId)}/students/${encodeURIComponent(userId)}/report`,
      { schema: LearnerReportSchema },
    ),

  analytics: (courseId: string): Promise<CourseAnalytics> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/analytics`, {
      schema: CourseAnalyticsSchema,
    }),

  assessments: (courseId: string): Promise<AssessmentSummary[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/assessments`, {
      schema: z.array(AssessmentSummarySchema),
    }),

  assessmentReport: (courseId: string, lessonId: string | null): Promise<AssessmentReport> =>
    apiRequest(
      `/instructor/courses/${encodeURIComponent(courseId)}/assessments/${lessonId ?? 'entrance'}`,
      { schema: AssessmentReportSchema },
    ),

  attemptDetail: (kind: AssessmentKind, attemptId: string): Promise<AttemptDetail> =>
    apiRequest(
      `/instructor/attempts/${kind.toLowerCase()}/${encodeURIComponent(attemptId)}`,
      { schema: AttemptDetailSchema },
    ),

  // ---- Submissions Grading & Learner Reviews -------------------------------
  submissions: (status: 'SUBMITTED' | 'APPROVED' | 'REJECTED'): Promise<InstructorSubmission[]> =>
    apiRequest(`/instructor/submissions?status=${status}`, {
      schema: z.array(InstructorSubmissionSchema),
    }),

  reviewSubmission: (id: string, body: SubmissionReview): Promise<void> =>
    apiRequest(`/instructor/submissions/${encodeURIComponent(id)}/review`, {
      method: 'POST',
      body,
    }),

  reviews: (courseId?: string, filter?: 'all' | 'unanswered' | 'reported'): Promise<InstructorReview[]> => {
    const qs = new URLSearchParams();
    if (courseId) qs.set('courseId', courseId);
    if (filter) qs.set('filter', filter);
    const q = qs.toString();
    return apiRequest(`/instructor/reviews${q ? `?${q}` : ''}`, {
      schema: z.array(InstructorReviewSchema),
    });
  },

  replyToReview: (courseId: string, userId: string, reply: string | null): Promise<void> =>
    apiRequest(
      `/instructor/courses/${encodeURIComponent(courseId)}/reviews/${encodeURIComponent(userId)}/reply`,
      { method: 'PUT', body: { reply } },
    ),

  reportReview: (courseId: string, userId: string, reason: string): Promise<void> =>
    apiRequest(
      `/instructor/courses/${encodeURIComponent(courseId)}/reviews/${encodeURIComponent(userId)}/report`,
      { method: 'POST', body: { reason } },
    ),

  // ---- Imaging Case & Dictionary -------------------------------------------
  annotationDictionary: (courseId: string): Promise<AnnotationTerm[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/annotation-terms`, {
      schema: z.array(AnnotationTermSchema),
    }),

  saveAnnotationDictionary: (
    courseId: string,
    terms: AnnotationTerm[],
  ): Promise<AnnotationTerm[]> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/annotation-terms`, {
      method: 'PUT',
      body: { terms },
      schema: z.array(AnnotationTermSchema),
    }),

  imagingCase: (lessonId: string): Promise<InstructorImagingCase> =>
    apiRequest(`/instructor/lessons/${encodeURIComponent(lessonId)}/imaging`, {
      schema: InstructorImagingCaseSchema,
    }),

  calibrateDicom: (assetId: string, mmPerPx: number): Promise<DicomImageMeta> =>
    apiRequest(`/instructor/media/${encodeURIComponent(assetId)}/calibration`, {
      method: 'PUT',
      body: { mmPerPx },
      schema: DicomImageMetaSchema,
    }),

  reviewImagingWorking: (attemptId: string, body: WorkingReview): Promise<AttemptWorking> =>
    apiRequest(`/instructor/imaging-attempts/${encodeURIComponent(attemptId)}/working`, {
      method: 'PUT',
      body,
      schema: AttemptWorkingSchema,
    }),

  // ---- Instructor Live Classes & Quizzes -----------------------------------
  liveClasses: (): Promise<LiveClassList> =>
    apiRequest('/instructor/live-classes', { schema: LiveClassListSchema }),

  courseLiveClasses: (courseId: string): Promise<LiveClassList> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/live-classes`, {
      schema: LiveClassListSchema,
    }),

  /** "Check link": what Zoom says about a pasted meeting/webinar link (read only). */
  checkZoomLink: (courseId: string, zoomLink: string): Promise<ZoomLinkInfo> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/live-classes/zoom-link`, {
      method: 'POST',
      body: { zoomLink },
      schema: ZoomLinkInfoSchema,
    }),

  createLiveClass: (courseId: string, body: LiveClassInput): Promise<LiveClassSummary> =>
    apiRequest(`/instructor/courses/${encodeURIComponent(courseId)}/live-classes`, {
      method: 'POST',
      body,
      schema: LiveClassSummarySchema,
    }),

  updateLiveClass: (id: string, body: Partial<LiveClassInput>): Promise<LiveClassSummary> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: LiveClassSummarySchema,
    }),

  /** reason is optional (shown to learners); omitted when empty, as on desktop. */
  cancelLiveClass: (id: string, reason?: string): Promise<LiveClassSummary> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: { reason },
      schema: LiveClassSummarySchema,
    }),

  startLiveClass: (id: string): Promise<LiveClassSummary> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/start`, {
      method: 'POST',
      schema: LiveClassSummarySchema,
    }),

  endLiveClass: (id: string): Promise<LiveClassSummary> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/end`, {
      method: 'POST',
      schema: LiveClassSummarySchema,
    }),

  liveAttendance: (id: string): Promise<LiveAttendanceReport> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/attendance`, {
      schema: LiveAttendanceReportSchema,
    }),

  liveAttendanceCsv: (id: string): Promise<string> =>
    downloadAdminCsvText(`/instructor/live-classes/${encodeURIComponent(id)}/attendance/export`),

  liveRegistrations: (id: string): Promise<LiveRegistrationsReport> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/registrations`, {
      schema: LiveRegistrationsReportSchema,
    }),

  liveRegistrationsCsv: (id: string): Promise<string> =>
    downloadAdminCsvText(`/instructor/live-classes/${encodeURIComponent(id)}/registrations/export`),

  liveQuizChoices: (id: string): Promise<LiveQuizChoices> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/quizzes`, {
      schema: LiveQuizChoicesSchema,
    }),

  launchLiveQuiz: (id: string, body: LiveQuizLaunchInput): Promise<LiveActiveQuiz> =>
    apiRequest(`/instructor/live-classes/${encodeURIComponent(id)}/quiz-launches`, {
      method: 'POST',
      body,
      schema: LiveActiveQuizSchema,
    }),

  closeLiveQuiz: (launchId: string): Promise<void> =>
    apiRequest(`/instructor/quiz-launches/${encodeURIComponent(launchId)}/close`, {
      method: 'POST',
    }),

  liveQuizResults: (launchId: string): Promise<LiveQuizResults> =>
    apiRequest(`/instructor/quiz-launches/${encodeURIComponent(launchId)}/results`, {
      schema: LiveQuizResultsSchema,
    }),

  answerLiveQuestion: (questionId: string, answer: string): Promise<void> =>
    apiRequest(`/instructor/live-questions/${encodeURIComponent(questionId)}/answer`, {
      method: 'POST',
      body: { answer },
    }),

  hideLiveQuestion: (questionId: string, hidden: boolean): Promise<void> =>
    apiRequest(`/instructor/live-questions/${encodeURIComponent(questionId)}/hide`, {
      method: 'POST',
      body: { hidden },
    }),

  // ---- Exam Proctor Console ------------------------------------------------
  proctorDashboard: (lessonId: string): Promise<ProctorDashboard> =>
    apiRequest(`/instructor/exams/${encodeURIComponent(lessonId)}/proctor`, {
      schema: ProctorDashboardSchema,
    }),

  proctorSnapshot: (eventId: string): Promise<{ dataUrl: string }> =>
    apiRequest(`/instructor/proctor-events/${encodeURIComponent(eventId)}/snapshot`, {
      schema: z.object({ dataUrl: z.string() }),
    }),

  warnExamSession: (sessionId: string, message: string): Promise<void> =>
    apiRequest(`/instructor/exam-sessions/${encodeURIComponent(sessionId)}/warn`, {
      method: 'POST',
      body: { message },
    }),

  noticeExamSession: (sessionId: string, message: string): Promise<void> =>
    apiRequest(`/instructor/exam-sessions/${encodeURIComponent(sessionId)}/notice`, {
      method: 'POST',
      body: { message },
    }),

  noticeAllExam: (lessonId: string, message: string): Promise<{ sent: number }> =>
    apiRequest(`/instructor/exams/${encodeURIComponent(lessonId)}/notice`, {
      method: 'POST',
      body: { message },
      schema: z.object({ sent: z.number().int() }),
    }),

  examSessionReport: (sessionId: string): Promise<ExamReport> =>
    apiRequest(`/instructor/exam-sessions/${encodeURIComponent(sessionId)}/report`, {
      schema: ExamReportSchema,
    }),

  reviewExamSession: (sessionId: string, body: ExamReviewInput): Promise<ExamReport> =>
    apiRequest(`/instructor/exam-sessions/${encodeURIComponent(sessionId)}/review`, {
      method: 'POST',
      body,
      schema: ExamReportSchema,
    }),

  terminateExamSession: (sessionId: string, reason: string): Promise<void> =>
    apiRequest(`/instructor/exam-sessions/${encodeURIComponent(sessionId)}/terminate`, {
      method: 'POST',
      body: { reason },
    }),
};
