import { BadRequestException, ConflictException } from '@nestjs/common';
import { type AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { type AccessService } from '../courses/access.service';
import { type ExamsService } from '../exams/exams.service';
import { type ImagingService } from '../imaging/imaging.service';
import { type PrismaService } from '../prisma/prisma.service';
import { LearningService } from './learning.service';

const user: AuthUser = { userId: 'u1', sessionId: 's', role: 'LEARNER' };

/** `quiz` / `imaging`: best score per scored lesson; null = never attempted (skipped). */
function setup({
  quiz = [] as (number | null)[],
  imaging = [] as (number | null)[],
  certificateEnabled = true,
  done = 4,
  existing = null as { serial: string } | null,
} = {}) {
  const rows = (kind: string, scores: (number | null)[]) => scores.map((score, i) => ({ id: `${kind}${i}`, score }));
  const grouped = (kind: string, scores: (number | null)[]) =>
    jest.fn().mockResolvedValue(
      rows(kind, scores)
        .filter((r) => r.score !== null)
        .map((r) => ({ lessonId: r.id, _max: { scorePercent: r.score } })),
    );
  const create = jest.fn(({ data }: { data: { serial: string } }) => Promise.resolve({ id: 'cert', ...data }));
  const prisma = {
    course: {
      findFirst: jest.fn().mockResolvedValue({ id: 'c1', certificateEnabled, isFree: true, certificateFeePaise: null }),
    },
    certificate: { findUnique: jest.fn().mockResolvedValue(existing), create },
    lesson: {
      count: jest.fn().mockResolvedValue(4),
      findMany: jest.fn().mockResolvedValue([...rows('q', quiz), ...rows('i', imaging)]),
    },
    lessonProgress: { count: jest.fn().mockResolvedValue(done) },
    quizAttempt: { groupBy: grouped('q', quiz) },
    imagingAttempt: { groupBy: grouped('i', imaging) },
  };
  const service = new LearningService(
    prisma as unknown as PrismaService,
    { isEnrolled: jest.fn().mockResolvedValue(true) } as unknown as AccessService,
    { log: jest.fn() } as unknown as AuditService,
    {} as ImagingService,
    {} as ExamsService,
  );
  return { service, create };
}

const claimError = async (service: LearningService) =>
  service.claimCertificate(user, 'course').then(
    () => null,
    (e: ConflictException | BadRequestException) => e,
  );

describe('claimCertificate', () => {
  it('issues above 50%', async () => {
    const { service, create } = setup({ quiz: [51] });
    await expect(service.claimCertificate(user, 'course')).resolves.toEqual({ serial: expect.stringMatching(/^OBG-/) });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['exactly 50%', { quiz: [50] }, 50],
    ['below 50%', { quiz: [30, 60] }, 45],
    ['a skipped quiz counting as 0', { quiz: [100, null] }, 50],
    ['quizzes and imaging cases together', { quiz: [80], imaging: [10] }, 45],
  ])('refuses %s', async (_name, scores, percent) => {
    const { service, create } = setup(scores);
    const error = await claimError(service);
    expect(error).toBeInstanceOf(ConflictException);
    expect(error?.getResponse()).toEqual({ code: 'SCORE_TOO_LOW', percent, abovePercent: 50, met: false });
    expect(create).not.toHaveBeenCalled();
  });

  it('needs no score when the course has nothing scored', async () => {
    const { service } = setup();
    await expect(service.claimCertificate(user, 'course')).resolves.toBeDefined();
  });

  it('still needs every lesson complete', async () => {
    const error = await claimError(setup({ quiz: [100], done: 3 }).service);
    expect(error?.getResponse()).toMatchObject({ code: 'COURSE_INCOMPLETE' });
  });

  it('returns a certificate already issued, whatever the score', async () => {
    const { service, create } = setup({ quiz: [10], existing: { serial: 'OBG-2026-ABCDEF' } });
    await expect(service.claimCertificate(user, 'course')).resolves.toEqual({ serial: 'OBG-2026-ABCDEF' });
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses when the course gives no certificate', async () => {
    const error = await claimError(setup({ quiz: [100], certificateEnabled: false }).service);
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error?.getResponse()).toMatchObject({ code: 'NO_CERTIFICATE' });
  });
});
