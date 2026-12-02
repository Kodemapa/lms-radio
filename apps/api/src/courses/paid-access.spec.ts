import { type AuthUser } from '../auth/auth-user';
import { type AppConfigService } from '../config/app-config.service';
import { type PrismaService } from '../prisma/prisma.service';
import { AccessService } from './access.service';
import { type CoursePermissions } from './course-permissions';

const learner: AuthUser = { userId: 'u1', sessionId: 's1', role: 'LEARNER' };

/** A learner who joined while the course was free, on a course that may since have become paid. */
function setup(course: { isFree: boolean }, source: 'FREE' | 'PAID') {
  const courseRow = {
    id: 'c1',
    slug: 'fetal',
    title: 'Fetal',
    status: 'PUBLISHED',
    instructorId: 'f1',
    sequentialAccess: false,
    entranceTestEnabled: false,
    ...course,
  };
  const active = (where: { AND?: unknown[] }) =>
    where.AND ? source === 'PAID' || course.isFree : true;
  const prisma = {
    lesson: {
      findFirst: jest.fn().mockResolvedValue({ id: 'l1', isPreview: false, course: courseRow }),
    },
    enrollment: {
      count: jest.fn(async ({ where }: { where: { AND?: unknown[] } }) => (active(where) ? 1 : 0)),
      findUnique: jest.fn().mockResolvedValue({ source, course: { isFree: course.isFree } }),
      upsert: jest.fn(),
    },
  };
  const permissions = { can: jest.fn().mockResolvedValue(false) } as unknown as CoursePermissions;
  const config = { get: () => false, isProduction: false } as unknown as AppConfigService;
  return new AccessService(prisma as unknown as PrismaService, permissions, config);
}

describe('access after a course becomes paid', () => {
  it('keeps access while the course is free', async () => {
    const access = setup({ isFree: true }, 'FREE');
    await expect(access.isEnrolled('u1', 'c1')).resolves.toBe(true);
    await expect(access.getAccessibleLesson(learner, 'l1')).resolves.toMatchObject({
      enrolled: true,
    });
  });

  it('closes lessons with PAYMENT_REQUIRED for learners who joined free', async () => {
    const access = setup({ isFree: false }, 'FREE');
    await expect(access.isEnrolled('u1', 'c1')).resolves.toBe(false);
    await expect(access.enrollmentLapsed('u1', 'c1')).resolves.toBe(true);
    await expect(access.getAccessibleLesson(learner, 'l1')).rejects.toMatchObject({
      response: { code: 'PAYMENT_REQUIRED', courseSlug: 'fetal' },
    });
  });

  it('keeps access for learners who paid', async () => {
    const access = setup({ isFree: false }, 'PAID');
    await expect(access.isEnrolled('u1', 'c1')).resolves.toBe(true);
    await expect(access.enrollmentLapsed('u1', 'c1')).resolves.toBe(false);
  });
});
