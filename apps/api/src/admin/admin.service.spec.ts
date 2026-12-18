import { type AuditService } from '../audit/audit.service';
import { type PrismaService } from '../prisma/prisma.service';
import { fakeMail, fakeNotifications } from '../test-utils';
import { AdminService } from './admin.service';

const admin = { userId: 'a1', sessionId: 's1', role: 'ADMIN' as const };
const course = { id: 'c1', title: 'Course', status: 'IN_REVIEW', instructorId: 'f1', publishedAt: null };

function setup() {
  const prisma = {
    course: { findUnique: jest.fn().mockResolvedValue(course), update: jest.fn().mockResolvedValue({}) },
    courseReviewEvent: { create: jest.fn().mockResolvedValue({}) },
    user: { findUnique: jest.fn().mockResolvedValue({ email: null, displayName: 'Dr F' }) },
  };
  const notifications = fakeNotifications();
  const service = new AdminService(prisma as unknown as PrismaService, { log: jest.fn() } as unknown as AuditService, fakeMail(), notifications);
  return { service, prisma, notifications };
}

describe('AdminService review history', () => {
  it('records "changes requested" with the note and returns the course to draft', async () => {
    const { service, prisma } = setup();
    await service.reject(admin, 'c1', '  Add one more lesson  ');
    expect(prisma.course.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { status: 'DRAFT', reviewNote: 'Add one more lesson' } });
    expect(prisma.courseReviewEvent.create).toHaveBeenCalledWith({
      data: { courseId: 'c1', kind: 'CHANGES_REQUESTED', note: 'Add one more lesson', actorId: 'a1' },
    });
  });

  it('notifies the instructor that changes were requested, with the note', async () => {
    const { service, notifications } = setup();
    await service.reject(admin, 'c1', 'Add one more lesson');
    expect(notifications.notify).toHaveBeenCalledWith({
      userId: 'f1',
      kind: 'COURSE_CHANGES_REQUESTED',
      data: { courseTitle: 'Course', note: 'Add one more lesson' },
      link: '/instructor/courses/c1/review',
    });
  });

  it('records publishing', async () => {
    const { service, prisma } = setup();
    await service.publish(admin, 'c1');
    expect(prisma.courseReviewEvent.create).toHaveBeenCalledWith({ data: { courseId: 'c1', kind: 'PUBLISHED', actorId: 'a1' } });
  });

  it('marks the course as sent back even without a note', async () => {
    const { service, prisma } = setup();
    await service.reject(admin, 'c1', null);
    expect(prisma.course.update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { status: 'DRAFT', reviewNote: '' } });
  });
});

describe('AdminService.reviewHistory (one row per course)', () => {
  const event = (id: string, courseId: string, kind: string, at: string) => ({
    id,
    courseId,
    kind,
    note: kind === 'CHANGES_REQUESTED' ? 'Add a thumbnail' : null,
    createdAt: new Date(at),
    actor: { displayName: 'Admin' },
    course: { id: courseId, title: `Course ${courseId}`, slug: courseId, status: 'PUBLISHED', instructor: { displayName: 'Dr Rao' } },
  });

  it('pages by course, newest activity first, with the latest step and the event count', async () => {
    const groupBy = jest.fn().mockResolvedValue([
      { courseId: 'b', _max: { createdAt: new Date('2026-12-02') }, _count: { _all: 3 } },
      { courseId: 'a', _max: { createdAt: new Date('2026-11-16') }, _count: { _all: 2 } },
    ]);
    const findMany = jest.fn().mockResolvedValue([
      event('e-a', 'a', 'APPROVED', '2026-11-16T10:00:00Z'),
      event('e-b', 'b', 'CHANGES_REQUESTED', '2026-12-02T10:00:00Z'),
    ]);
    const prisma = { courseReviewEvent: { groupBy, findMany }, course: { count: jest.fn().mockResolvedValue(2) } };
    const service = new AdminService(prisma as unknown as PrismaService, { log: jest.fn() } as unknown as AuditService, fakeMail(), fakeNotifications());

    const result = await service.reviewHistory(1, 10);

    expect(groupBy).toHaveBeenCalledWith(expect.objectContaining({ by: ['courseId'], skip: 0, take: 10 }));
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { courseId: { in: ['b', 'a'] } }, distinct: ['courseId'] }));
    expect(result.total).toBe(2);
    expect(result.items.map((i) => [i.course.id, i.eventCount, i.latest.kind])).toEqual([
      ['b', 3, 'CHANGES_REQUESTED'],
      ['a', 2, 'APPROVED'],
    ]);
    expect(result.items[0]!.latest).toMatchObject({ note: 'Add a thumbnail', actorName: 'Admin' });
  });
});

describe('AdminService.importedDrafts', () => {
  function withCourses(total: number) {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'c1',
        title: 'Doppler in Obstetrics',
        status: 'DRAFT',
        updatedAt: new Date('2026-12-17T04:34:09Z'),
        instructor: { displayName: 'Dr Rao' },
        category: null,
        _count: { lessons: 6 },
      },
    ]);
    const prisma = { course: { count: jest.fn().mockResolvedValue(total), findMany } };
    const service = new AdminService(prisma as unknown as PrismaService, { log: jest.fn() } as unknown as AuditService, fakeMail(), fakeNotifications());
    return { service, findMany };
  }

  it('lists imported drafts of every instructor, latest first', async () => {
    const { service, findMany } = withCourses(1);
    const result = await service.importedDrafts(1, 10);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'DRAFT', importKey: { not: null } }, orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }], skip: 0, take: 10 }),
    );
    expect(result).toEqual({
      items: [
        { id: 'c1', title: 'Doppler in Obstetrics', status: 'DRAFT', instructorName: 'Dr Rao', categoryName: null, lessonCount: 6, updatedAt: '2026-12-17T04:34:09.000Z' },
      ],
      total: 1,
      page: 1,
      pageSize: 10,
    });
  });

  it('shows the last page when the page is past the end', async () => {
    const { service, findMany } = withCourses(11);
    expect((await service.importedDrafts(9, 10)).page).toBe(2);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10 }));
  });
});
