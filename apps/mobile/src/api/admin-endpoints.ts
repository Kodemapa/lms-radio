import {
  AdminAuditPageSchema,
  AdminCategorySchema,
  AdminDrmListSchema,
  AdminMailStatusSchema,
  AdminMailTestResultSchema,
  AdminReviewHistorySchema,
  AdminReviewListSchema,
  AdminStatsSchema,
  AdminUserDetailSchema,
  AdminUserListResponseSchema,
  ApplicationFieldSchema,
  ContactMessageListSchema,
  ContactMessageSchema,
  ContentPageSchema,
  FaqSchema,
  InstructorApplicationSchema,
  MessageOverrideSchema,
  ReviewQueueItemSchema,
  SiteSettingsSchema,
  StandardApplicationFieldSchema,
  type AdminAuditPage,
  type AdminCategory,
  type AdminCreateInstructor,
  type AdminDrmList,
  type AdminExport,
  type AdminMailStatus,
  type AdminMailTestResult,
  type AdminReviewHistory,
  type AdminReviewList,
  type AdminStats,
  type AdminUserDetail,
  type AdminUserListResponse,
  type AdminUserStatus,
  type ApplicationField,
  type ApplicationFieldInput,
  type CategoryInput,
  type CategoryOrder,
  type ContactMessage,
  type ContactMessageList,
  type ContactStatus,
  type ContentPage,
  type ContentPageInput,
  type Faq,
  type FaqInput,
  type InstructorApplication,
  type MessageOverride,
  type MessageOverrideInput,
  type ReviewQueueItem,
  type Role,
  type SiteSettings,
  type StandardApplicationField,
  type StandardApplicationFieldKey,
  type StandardApplicationFieldUpdate,
} from '@obgyn/types';
import { z } from 'zod';
import { API_URL } from '../config/env';
import { loadTokens } from './auth-storage';
import { ApiError, apiRequest, refreshTokensShared } from './client';

export async function downloadAdminCsvText(path: string): Promise<string> {
  let tokens = await loadTokens();
  if (!tokens) throw new ApiError(401, 'Not signed in');

  const doFetch = (token: string) =>
    fetch(`${API_URL}${path.startsWith('/') ? path : `/${path}`}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

  let res = await doFetch(tokens.accessToken);
  if (res.status === 401) {
    const refreshed = await refreshTokensShared();
    if (refreshed) {
      tokens = refreshed;
      res = await doFetch(tokens.accessToken);
    }
  }
  if (!res.ok) {
    throw new ApiError(res.status, `Export failed (${res.status})`);
  }
  return res.text();
}

export const adminApi = {
  stats: (): Promise<AdminStats> =>
    apiRequest('/admin/stats', { schema: AdminStatsSchema }),

  // ---- Users & Instructors --------------------------------------------------
  users: (params: {
    q?: string;
    role?: Role;
    status?: AdminUserStatus;
    page?: number;
    pageSize?: number;
    sortBy?: 'createdAt' | 'displayName';
    order?: 'asc' | 'desc';
  }): Promise<AdminUserListResponse> => {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.role) qs.set('role', params.role);
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.order) qs.set('order', params.order);
    const query = qs.toString();
    return apiRequest(`/admin/users${query ? `?${query}` : ''}`, {
      schema: AdminUserListResponseSchema,
    });
  },

  createInstructor: (body: AdminCreateInstructor): Promise<{ id: string }> =>
    apiRequest('/admin/users/instructors', {
      method: 'POST',
      body,
      schema: z.object({ id: z.string().uuid() }),
    }),

  userDetail: (id: string): Promise<AdminUserDetail> =>
    apiRequest(`/admin/users/${encodeURIComponent(id)}`, { schema: AdminUserDetailSchema }),

  blockUser: (id: string, reason: string): Promise<void> =>
    apiRequest(`/admin/users/${encodeURIComponent(id)}/block`, {
      method: 'POST',
      body: { reason },
    }),

  unblockUser: (id: string, reason: string): Promise<void> =>
    apiRequest(`/admin/users/${encodeURIComponent(id)}/unblock`, {
      method: 'POST',
      body: { reason },
    }),

  changeUserRole: (id: string, role: Role, reason: string): Promise<void> =>
    apiRequest(`/admin/users/${encodeURIComponent(id)}/role`, {
      method: 'PATCH',
      body: { role, reason },
    }),

  deleteUser: (id: string, reason: string): Promise<void> =>
    apiRequest(`/admin/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: { reason },
    }),

  // ---- Instructor Applications ----------------------------------------------
  applications: (status: 'PENDING' | 'APPROVED' | 'REJECTED'): Promise<InstructorApplication[]> =>
    apiRequest(`/admin/instructor-applications?status=${status}`, {
      schema: z.array(InstructorApplicationSchema),
    }),

  approveApplication: (id: string, note: string | null): Promise<void> =>
    apiRequest(`/admin/instructor-applications/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: { note },
    }),

  rejectApplication: (id: string, note: string | null): Promise<void> =>
    apiRequest(`/admin/instructor-applications/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: { note },
    }),

  // ---- Course Review Queue & History ----------------------------------------
  courseReviewQueue: (): Promise<ReviewQueueItem[]> =>
    apiRequest('/admin/courses/review', { schema: z.array(ReviewQueueItemSchema) }),

  courseReviewHistory: (page = 1, pageSize = 10): Promise<AdminReviewHistory> =>
    apiRequest(`/admin/courses/review/history?page=${page}&pageSize=${pageSize}`, {
      schema: AdminReviewHistorySchema,
    }),

  publishCourse: (id: string): Promise<void> =>
    apiRequest(`/admin/courses/${encodeURIComponent(id)}/publish`, { method: 'POST' }),

  rejectCourse: (id: string, note: string | null): Promise<void> =>
    apiRequest(`/admin/courses/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: { note },
    }),

  // ---- Reported & Hidden Reviews Moderation ---------------------------------
  reviews: (status: 'REPORTED' | 'HIDDEN' | 'ALL', page = 1): Promise<AdminReviewList> =>
    apiRequest(`/admin/reviews?status=${status}&page=${page}&pageSize=25`, {
      schema: AdminReviewListSchema,
    }),

  decideReview: (
    courseId: string,
    userId: string,
    decision: 'hide' | 'restore' | 'dismiss',
    reason: string,
  ): Promise<void> =>
    apiRequest(
      `/admin/reviews/${encodeURIComponent(courseId)}/${encodeURIComponent(userId)}/${decision}`,
      { method: 'POST', body: { reason } },
    ),

  // ---- Categories -----------------------------------------------------------
  categories: (): Promise<AdminCategory[]> =>
    apiRequest('/admin/categories', { schema: z.array(AdminCategorySchema) }),

  createCategory: (body: CategoryInput): Promise<AdminCategory> =>
    apiRequest('/admin/categories', { method: 'POST', body, schema: AdminCategorySchema }),

  updateCategory: (id: string, body: CategoryInput): Promise<AdminCategory> =>
    apiRequest(`/admin/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: AdminCategorySchema,
    }),

  reorderCategories: (body: CategoryOrder): Promise<AdminCategory[]> =>
    apiRequest('/admin/categories/order', {
      method: 'PUT',
      body,
      schema: z.array(AdminCategorySchema),
    }),

  deleteCategory: (id: string): Promise<void> =>
    apiRequest(`/admin/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ---- Application Form Fields ----------------------------------------------
  standardFields: (): Promise<StandardApplicationField[]> =>
    apiRequest('/admin/application-fields/standard', {
      schema: z.array(StandardApplicationFieldSchema),
    }),

  updateStandardField: (
    key: StandardApplicationFieldKey,
    body: StandardApplicationFieldUpdate,
  ): Promise<StandardApplicationField[]> =>
    apiRequest(`/admin/application-fields/standard/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body,
      schema: z.array(StandardApplicationFieldSchema),
    }),

  extraFields: (): Promise<ApplicationField[]> =>
    apiRequest('/admin/application-fields', { schema: z.array(ApplicationFieldSchema) }),

  createExtraField: (body: ApplicationFieldInput): Promise<ApplicationField> =>
    apiRequest('/admin/application-fields', {
      method: 'POST',
      body,
      schema: ApplicationFieldSchema,
    }),

  updateExtraField: (id: string, body: ApplicationFieldInput): Promise<ApplicationField> =>
    apiRequest(`/admin/application-fields/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: ApplicationFieldSchema,
    }),

  reorderExtraFields: (ids: string[]): Promise<ApplicationField[]> =>
    apiRequest('/admin/application-fields/order', {
      method: 'PUT',
      body: { ids },
      schema: z.array(ApplicationFieldSchema),
    }),

  deleteExtraField: (id: string): Promise<void> =>
    apiRequest(`/admin/application-fields/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // ---- Media DRM Packaging --------------------------------------------------
  drmMedia: (status?: 'QUEUED' | 'PACKAGING' | 'READY' | 'FAILED', page = 1): Promise<AdminDrmList> => {
    const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (status) qs.set('status', status);
    return apiRequest(`/admin/media/drm?${qs.toString()}`, { schema: AdminDrmListSchema });
  },

  retryDrm: (assetId: string, force = false): Promise<void> =>
    apiRequest(
      `/admin/media/${encodeURIComponent(assetId)}/drm/retry?force=${force ? 'true' : 'false'}`,
      { method: 'POST' },
    ),

  // ---- Content Pages, FAQs, Settings, UI Text, Mail & Contact Inbox ---------
  pages: (): Promise<ContentPage[]> =>
    apiRequest('/admin/content/pages', { schema: z.array(ContentPageSchema) }),

  createPage: (body: ContentPageInput): Promise<ContentPage> =>
    apiRequest('/admin/content/pages', { method: 'POST', body, schema: ContentPageSchema }),

  updatePage: (id: string, body: ContentPageInput): Promise<ContentPage> =>
    apiRequest(`/admin/content/pages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: ContentPageSchema,
    }),

  deletePage: (id: string): Promise<void> =>
    apiRequest(`/admin/content/pages/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  faqs: (): Promise<Faq[]> =>
    apiRequest('/admin/content/faqs', { schema: z.array(FaqSchema) }),

  createFaq: (body: FaqInput): Promise<Faq> =>
    apiRequest('/admin/content/faqs', { method: 'POST', body, schema: FaqSchema }),

  updateFaq: (id: string, body: FaqInput): Promise<Faq> =>
    apiRequest(`/admin/content/faqs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
      schema: FaqSchema,
    }),

  deleteFaq: (id: string): Promise<void> =>
    apiRequest(`/admin/content/faqs/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  settings: (): Promise<SiteSettings> =>
    apiRequest('/admin/content/settings', { schema: SiteSettingsSchema }),

  saveSettings: (body: SiteSettings): Promise<SiteSettings> =>
    apiRequest('/admin/content/settings', {
      method: 'PUT',
      body,
      schema: SiteSettingsSchema,
    }),

  messageOverrides: (): Promise<MessageOverride[]> =>
    apiRequest('/admin/content/messages', { schema: z.array(MessageOverrideSchema) }),

  saveMessageOverride: (body: MessageOverrideInput): Promise<void> =>
    apiRequest('/admin/content/messages', { method: 'PUT', body }),

  contactMessages: (status?: ContactStatus, page = 1): Promise<ContactMessageList> => {
    const qs = new URLSearchParams({ page: String(page), pageSize: '15' });
    if (status) qs.set('status', status);
    return apiRequest(`/admin/content/contact?${qs.toString()}`, {
      schema: ContactMessageListSchema,
    });
  },

  setContactStatus: (id: string, status: ContactStatus): Promise<ContactMessage> =>
    apiRequest(`/admin/content/contact/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status },
      schema: ContactMessageSchema,
    }),

  deleteContact: (id: string): Promise<void> =>
    apiRequest(`/admin/content/contact/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  mailStatus: (): Promise<AdminMailStatus> =>
    apiRequest('/admin/mail', { schema: AdminMailStatusSchema }),

  sendMailTest: (to: string): Promise<AdminMailTestResult> =>
    apiRequest('/admin/mail/test', {
      method: 'POST',
      body: { to },
      schema: AdminMailTestResultSchema,
    }),

  // ---- Audit Log & CSV Exports ----------------------------------------------
  audit: (params: {
    action?: string;
    resource?: string;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  }): Promise<AdminAuditPage> => {
    const qs = new URLSearchParams();
    if (params.action) qs.set('action', params.action);
    if (params.resource) qs.set('resource', params.resource);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.cursor) qs.set('cursor', params.cursor);
    if (params.limit) qs.set('limit', String(params.limit));
    const query = qs.toString();
    return apiRequest(`/admin/audit${query ? `?${query}` : ''}`, { schema: AdminAuditPageSchema });
  },

  exportCourseOptions: (): Promise<{ id: string; title: string }[]> =>
    apiRequest('/admin/exports/options/courses', {
      schema: z.array(z.object({ id: z.string().uuid(), title: z.string() })),
    }),

  downloadExportCsv: (
    kind: AdminExport,
    opts?: { courseId?: string; includeContacts?: boolean },
  ): Promise<string> => {
    const qs = new URLSearchParams();
    if (opts?.courseId) qs.set('courseId', opts.courseId);
    if (opts?.includeContacts) qs.set('includeContacts', 'true');
    const query = qs.toString();
    return downloadAdminCsvText(`/admin/exports/${kind}${query ? `?${query}` : ''}`);
  },

  downloadAuditCsv: (params: {
    action?: string;
    resource?: string;
    from?: string;
    to?: string;
  }): Promise<string> => {
    const qs = new URLSearchParams();
    if (params.action) qs.set('action', params.action);
    if (params.resource) qs.set('resource', params.resource);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    const query = qs.toString();
    return downloadAdminCsvText(`/admin/audit/export${query ? `?${query}` : ''}`);
  },
};
