import { ForbiddenException } from '@nestjs/common';
import { type AuthUser } from '../auth/auth-user';
import { type PrismaService } from '../prisma/prisma.service';
import { allows, CoursePermissions } from './course-permissions';

const COURSE = { id: 'c1', instructorId: 'owner', status: 'DRAFT', title: 'T', slug: 't' };
const user = (userId: string, role: AuthUser['role'] = 'FACULTY'): AuthUser => ({ userId, sessionId: 's', role });

function setup(collaborator: { role: 'EDITOR' | 'GRADER'; status: 'PENDING' | 'ACCEPTED' } | null) {
  const prisma = {
    course: { findUnique: jest.fn().mockResolvedValue(COURSE), findMany: jest.fn().mockResolvedValue([]) },
    courseCollaborator: { findUnique: jest.fn().mockResolvedValue(collaborator), findMany: jest.fn().mockResolvedValue([]) },
  };
  return new CoursePermissions(prisma as unknown as PrismaService);
}

describe('CoursePermissions', () => {
  it('recognises owners and admins (what each may do is tested below)', async () => {
    const perms = setup(null);
    expect(await perms.role(user('owner'), COURSE)).toBe('OWNER');
    expect(await perms.role(user('a', 'ADMIN'), COURSE)).toBe('ADMIN');
  });

  it('gives other faculty nothing unless they accepted an invitation', async () => {
    expect(await setup(null).role(user('other'), COURSE)).toBeNull();
    expect(await setup({ role: 'EDITOR', status: 'PENDING' }).role(user('other'), COURSE)).toBeNull();
    expect(await setup({ role: 'EDITOR', status: 'ACCEPTED' }).role(user('other'), COURSE)).toBe('EDITOR');
  });

  it('never treats learners as collaborators', async () => {
    expect(await setup({ role: 'EDITOR', status: 'ACCEPTED' }).role(user('l', 'LEARNER'), COURSE)).toBeNull();
  });

  it('maps roles to needs', () => {
    expect(allows('GRADER', 'grade')).toBe(true);
    expect(allows('GRADER', 'view')).toBe(true);
    expect(allows('GRADER', 'edit')).toBe(false);
    expect(allows('EDITOR', 'edit')).toBe(true);
    expect(allows('EDITOR', 'own')).toBe(false);
    expect(allows('OWNER', 'own')).toBe(true);
  });

  it('assert() refuses what the role does not allow', async () => {
    await expect(setup({ role: 'GRADER', status: 'ACCEPTED' }).assert(user('g'), 'c1', 'edit')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup({ role: 'GRADER', status: 'ACCEPTED' }).assert(user('g'), 'c1', 'grade')).resolves.toMatchObject({ role: 'GRADER' });
  });
});

const admin: AuthUser = { userId: 'admin-1', sessionId: 's', role: 'ADMIN' };
const someoneElsesCourse = { id: 'c1', instructorId: 'faculty-1' };
const adminsOwnCourse = { id: 'c2', instructorId: 'admin-1' };

function setupAdmin() {
  const prisma = {
    courseCollaborator: { findUnique: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    course: { findMany: jest.fn().mockResolvedValue([{ id: 'c2' }]) },
  };
  return new CoursePermissions(prisma as unknown as PrismaService);
}

describe('admins review courses but do not edit other people’s courses', () => {
  it('lets admins view and grade any course', async () => {
    const permissions = setupAdmin();
    await expect(permissions.can(admin, someoneElsesCourse, 'view')).resolves.toBe(true);
    await expect(permissions.can(admin, someoneElsesCourse, 'grade')).resolves.toBe(true);
  });

  it('refuses admins editing or owning actions on someone else’s course', async () => {
    const permissions = setupAdmin();
    await expect(permissions.role(admin, someoneElsesCourse)).resolves.toBe('ADMIN');
    await expect(permissions.can(admin, someoneElsesCourse, 'edit')).resolves.toBe(false);
    await expect(permissions.can(admin, someoneElsesCourse, 'own')).resolves.toBe(false);
  });

  it('treats an admin as the owner of a course they created', async () => {
    const permissions = setupAdmin();
    await expect(permissions.role(admin, adminsOwnCourse)).resolves.toBe('OWNER');
    await expect(permissions.can(admin, adminsOwnCourse, 'edit')).resolves.toBe(true);
    await expect(permissions.can(admin, adminsOwnCourse, 'own')).resolves.toBe(true);
  });

  it('lists every course for admins viewing, only their own for editing', async () => {
    const permissions = setupAdmin();
    await expect(permissions.courseIds(admin, 'view')).resolves.toBeNull();
    await expect(permissions.courseIds(admin, 'edit')).resolves.toEqual(['c2']);
  });

  it('keeps co-instructor rights as before', () => {
    expect(allows('EDITOR', 'edit')).toBe(true);
    expect(allows('EDITOR', 'own')).toBe(false);
    expect(allows('GRADER', 'edit')).toBe(false);
    expect(allows('OWNER', 'own')).toBe(true);
  });
});
