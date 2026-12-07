import { BadRequestException } from '@nestjs/common';
import { type AuditService } from '../audit/audit.service';
import { type PrismaService } from '../prisma/prisma.service';
import { STANDARD_FIELDS_SETTING_KEY, StandardApplicationFieldsService } from './standard-fields.service';

const admin = { userId: 'a1', sessionId: 's1', role: 'ADMIN' as const };

function setup(stored: unknown = null) {
  let value = stored;
  const prisma = {
    siteSetting: {
      findUnique: jest.fn(async () => (value === null ? null : { key: STANDARD_FIELDS_SETTING_KEY, value })),
      upsert: jest.fn(async ({ update }: { update: { value: unknown } }) => {
        value = update.value;
        return {};
      }),
    },
  };
  const audit = { log: jest.fn() };
  const service = new StandardApplicationFieldsService(prisma as unknown as PrismaService, audit as unknown as AuditService);
  return { service, prisma, audit };
}

describe('StandardApplicationFieldsService', () => {
  it('lists the built-in questions with their defaults before any change', async () => {
    const { service } = setup();
    const fields = await service.list();
    expect(fields.map((field) => [field.key, field.required, field.hidden])).toEqual([
      ['headline', true, false],
      ['qualifications', true, false],
      ['experienceYears', true, false],
      ['registrationNumber', false, false],
      ['bio', true, false],
    ]);
  });

  it('hides a question, keeps the others as they were, and audit-logs it as hidden', async () => {
    const { service, prisma, audit } = setup();
    const fields = await service.update(admin, 'registrationNumber', { label: null, helpText: null, required: false, hidden: true });
    expect(fields.find((field) => field.key === 'registrationNumber')?.hidden).toBe(true);
    expect(fields.filter((field) => field.hidden)).toHaveLength(1);
    expect(prisma.siteSetting.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { key: STANDARD_FIELDS_SETTING_KEY } }));
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'admin.application_standard_field_hidden', resourceId: 'registrationNumber' }),
    );
  });

  it('rewords a question and logs it as an update', async () => {
    const { service, audit } = setup();
    const fields = await service.update(admin, 'bio', { label: 'About your teaching', helpText: 'Two or three lines', required: true, hidden: false });
    expect(fields.find((field) => field.key === 'bio')).toEqual({
      key: 'bio',
      label: 'About your teaching',
      helpText: 'Two or three lines',
      required: true,
      hidden: false,
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'admin.application_standard_field_updated' }));
  });

  it('refuses an unknown question key', async () => {
    const { service } = setup();
    await expect(service.update(admin, 'salary', { label: null, helpText: null, required: false, hidden: true })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses wording about fetal sex (PC-PNDT)', async () => {
    const { service, prisma } = setup();
    await expect(
      service.update(admin, 'headline', { label: 'Can you tell the baby gender on scan?', helpText: null, required: true, hidden: false }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.siteSetting.upsert).not.toHaveBeenCalled();
  });
});
