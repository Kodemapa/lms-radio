import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { type AdminImportedCourses, type AdminReviewHistory, type InstructorApplication, type ReviewQueueItem } from '@obgyn/types';
import { AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { APPLICATION_INCLUDE, toApplication } from '../applications/applications.service';
import { COURSE_SUMMARY_INCLUDE, toCourseSummary } from '../courses/course-mapper';
import { MailService } from '../mail/mail.service';
import { applicationDecisionEmail, courseDecisionEmail } from '../mail/templates';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { pageArgs, pageCount } from './paging';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  async reviewQueue(): Promise<ReviewQueueItem[]> {
    const courses = await this.prisma.course.findMany({
      where: { status: 'IN_REVIEW' },
      include: COURSE_SUMMARY_INCLUDE,
      orderBy: { submittedAt: 'asc' },
    });
    return courses.map((course) => ({
      ...toCourseSummary(course),
      submittedAt: course.submittedAt?.toISOString() ?? null,
    }));
  }

  /**
   * Bulk-imported courses nobody has submitted yet, so an import shows up for admins at
   * once. They leave this list for the review queue when their owner submits them.
   */
  async importedDrafts(page: number, pageSize: number): Promise<AdminImportedCourses> {
    const where = { status: 'DRAFT', importKey: { not: null } } as const;
    const total = await this.prisma.course.count({ where });
    // The list shrinks as courses are submitted: a page past the end shows the last one.
    const current = Math.min(page, Math.max(1, pageCount(total, pageSize)));
    const courses = await this.prisma.course.findMany({
      where,
      select: {
        id: true,
        title: true,
        status: true,
        updatedAt: true,
        instructor: { select: { displayName: true } },
        category: { select: { name: true } },
        _count: { select: { lessons: { where: { deletedAt: null, chapter: { deletedAt: null } } } } },
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      ...pageArgs(current, pageSize),
    });
    return {
      items: courses.map((course) => ({
        id: course.id,
        title: course.title,
        status: course.status,
        instructorName: course.instructor?.displayName ?? null,
        categoryName: course.category?.name ?? null,
        lessonCount: course._count.lessons,
        updatedAt: course.updatedAt.toISOString(),
      })),
      total,
      page: current,
      pageSize,
    };
  }

  async publish(admin: AuthUser, courseId: string): Promise<void> {
    const course = await this.inReview(courseId);
    await this.prisma.course.update({
      where: { id: course.id },
      data: { status: 'PUBLISHED', publishedAt: course.publishedAt ?? new Date(), reviewNote: null },
    });
    await this.log(admin, 'course.published', 'course', course.id);
    await this.prisma.courseReviewEvent.create({ data: { courseId: course.id, kind: 'PUBLISHED', actorId: admin.userId } });
    await this.notifyInstructor(course, true);
  }

  async reject(admin: AuthUser, courseId: string, note: string | null): Promise<void> {
    const course = await this.inReview(courseId);
    await this.prisma.course.update({
      where: { id: course.id },
      data: { status: 'DRAFT', reviewNote: note?.trim() || '' },
    });
    await this.log(admin, 'course.rejected', 'course', course.id, note);
    await this.prisma.courseReviewEvent.create({
      data: { courseId: course.id, kind: 'CHANGES_REQUESTED', note: note?.trim() || null, actorId: admin.userId },
    });
    await this.notifyInstructor(course, false, note?.trim() || null);
  }

  /** Review steps across all courses, newest first: what was decided after a course left the queue. */
  /**
   * Review activity per course: one row per course that has review events, newest latest
   * event first, with its event count and latest step (paged by course).
   */
  async reviewHistory(page: number, pageSize: number): Promise<AdminReviewHistory> {
    const [groups, total] = await Promise.all([
      this.prisma.courseReviewEvent.groupBy({
        by: ['courseId'],
        _max: { createdAt: true },
        _count: { _all: true },
        orderBy: [{ _max: { createdAt: 'desc' } }, { courseId: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.course.count({ where: { reviewEvents: { some: {} } } }),
    ]);
    const ids = groups.map((g) => g.courseId);
    const latest = await this.prisma.courseReviewEvent.findMany({
      where: { courseId: { in: ids } },
      orderBy: [{ courseId: 'asc' }, { createdAt: 'desc' }],
      distinct: ['courseId'],
      include: {
        actor: { select: { displayName: true } },
        course: { select: { id: true, title: true, slug: true, status: true, instructor: { select: { displayName: true } } } },
      },
    });
    const byCourse = new Map(latest.map((row) => [row.courseId, row]));
    return {
      items: groups.flatMap((group) => {
        const row = byCourse.get(group.courseId);
        if (!row) return [];
        return [
          {
            course: { id: row.course.id, title: row.course.title, slug: row.course.slug, status: row.course.status },
            instructorName: row.course.instructor?.displayName ?? null,
            eventCount: group._count._all,
            latest: {
              id: row.id,
              kind: row.kind,
              note: row.note,
              actorName: row.actor?.displayName ?? null,
              createdAt: row.createdAt.toISOString(),
            },
          },
        ];
      }),
      total,
      page,
      pageSize,
    };
  }

  async applications(status: 'PENDING' | 'APPROVED' | 'REJECTED'): Promise<InstructorApplication[]> {
    const rows = await this.prisma.instructorApplication.findMany({
      where: { status },
      include: APPLICATION_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toApplication);
  }

  async decideApplication(admin: AuthUser, id: string, approve: boolean, note: string | null): Promise<void> {
    const application = await this.prisma.instructorApplication.findUnique({
      where: { id },
      include: { user: { select: { role: true, email: true, displayName: true } } },
    });
    if (!application) throw new NotFoundException();
    if (application.status !== 'PENDING') throw new ConflictException({ code: 'ALREADY_DECIDED' });

    await this.prisma.$transaction([
      this.prisma.instructorApplication.update({
        where: { id },
        data: {
          status: approve ? 'APPROVED' : 'REJECTED',
          reviewNote: note?.trim() || null,
          reviewedById: admin.userId,
          reviewedAt: new Date(),
        },
      }),
      ...(approve
        ? [
            this.prisma.user.update({
              where: { id: application.userId },
              data: {
                role: application.user.role === 'ADMIN' ? 'ADMIN' : 'FACULTY',
                // Empty when the question was hidden: keep what the profile already has.
                headline: application.headline || undefined,
                bio: application.bio || undefined,
              },
            }),
          ]
        : []),
    ]);
    await this.log(
      admin,
      approve ? 'instructor_application.approved' : 'instructor_application.rejected',
      'instructor_application',
      id,
      note,
    );
    await this.notifications.notify({
      userId: application.userId,
      kind: approve ? 'APPLICATION_APPROVED' : 'APPLICATION_REJECTED',
      data: { note: note?.trim() || '' },
      link: approve ? '/instructor' : '/become-instructor',
    });
    if (application.user.email) {
      this.mail.sendInBackground([applicationDecisionEmail(application.user.email, application.user.displayName, approve)]);
    }
  }

  private async notifyInstructor(
    course: { id: string; title: string; instructorId: string | null; reviewNote?: string | null },
    published: boolean,
    note: string | null = null,
  ) {
    if (!course.instructorId) return;
    await this.notifications.notify({
      userId: course.instructorId,
      kind: published ? 'COURSE_PUBLISHED' : 'COURSE_CHANGES_REQUESTED',
      data: { courseTitle: course.title, ...(published ? {} : { note: note ?? '' }) },
      // The review page: the decision in full, what to do next, and the timeline.
      link: `/instructor/courses/${course.id}/review`,
    });
    const owner = await this.prisma.user.findUnique({ where: { id: course.instructorId }, select: { email: true, displayName: true } });
    if (owner?.email) {
      this.mail.sendInBackground([courseDecisionEmail(owner.email, owner.displayName, course.title, course.id, published)]);
    }
  }

  private async inReview(courseId: string) {
    const course = await this.prisma.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException();
    if (course.status !== 'IN_REVIEW') throw new ConflictException({ code: 'NOT_IN_REVIEW' });
    return course;
  }

  private log(admin: AuthUser, action: string, resource: string, resourceId: string, note?: string | null) {
    return this.audit.log({
      actorId: admin.userId,
      action,
      resource,
      resourceId,
      metadata: note ? { note } : undefined,
    });
  }
}
