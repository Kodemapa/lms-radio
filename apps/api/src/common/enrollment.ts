import { type Prisma } from '@prisma/client';

/**
 * Enrolments that give access to a course: any enrolment while the course is free, or one
 * that was paid for. A learner who joined a course while it was free loses access when it
 * becomes paid, until they buy it (their progress is kept). Use with Prisma `where`, e.g.
 * `{ userId, courseId, ...ACTIVE_ENROLLMENT }`; it uses `AND`, so it combines with `OR`.
 */
export const ACTIVE_ENROLLMENT = {
  AND: [{ OR: [{ source: 'PAID' }, { course: { isFree: true } }] }],
} satisfies Prisma.EnrollmentWhereInput;
