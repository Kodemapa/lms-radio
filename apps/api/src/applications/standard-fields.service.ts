import { BadRequestException, Injectable } from '@nestjs/common';
import {
  findFetalSexDeterminationText,
  resolveStandardApplicationFields,
  StandardApplicationFieldKeySchema,
  StandardApplicationFieldUpdateSchema,
  type StandardApplicationField,
} from '@obgyn/types';
import { type Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { type AuthUser } from '../auth/auth-user';
import { zodOrThrow } from '../common/zod';
import { PrismaService } from '../prisma/prisma.service';

/** SiteSetting row holding the admin's settings for the built-in questions, keyed by question. */
export const STANDARD_FIELDS_SETTING_KEY = 'application.standardFields';

/**
 * The built-in questions on "Become an instructor" (headline, qualifications, experience,
 * registration number, bio). Their answers live in fixed columns, so admins can reword them,
 * make them optional or required, and hide/restore them, but never delete them outright.
 */
@Injectable()
export class StandardApplicationFieldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<StandardApplicationField[]> {
    const row = await this.prisma.siteSetting.findUnique({ where: { key: STANDARD_FIELDS_SETTING_KEY } });
    return resolveStandardApplicationFields(row?.value);
  }

  async update(admin: AuthUser, rawKey: string, body: unknown): Promise<StandardApplicationField[]> {
    const parsedKey = StandardApplicationFieldKeySchema.safeParse(rawKey);
    if (!parsedKey.success) throw new BadRequestException({ code: 'UNKNOWN_FIELD' });
    const key = parsedKey.data;
    const input = zodOrThrow(StandardApplicationFieldUpdateSchema, body);
    if (findFetalSexDeterminationText([input.label ?? '', input.helpText ?? ''].join('\n')).length) {
      throw new BadRequestException({ code: 'PCPNDT_BLOCKED' });
    }

    const current = await this.list();
    const before = current.find((field) => field.key === key)!;
    const value = Object.fromEntries(
      current.map(({ key: fieldKey, ...settings }) => [fieldKey, fieldKey === key ? input : settings]),
    ) as Prisma.InputJsonObject;
    await this.prisma.siteSetting.upsert({
      where: { key: STANDARD_FIELDS_SETTING_KEY },
      create: { key: STANDARD_FIELDS_SETTING_KEY, value, updatedById: admin.userId },
      update: { value, updatedById: admin.userId },
    });
    await this.audit.log({
      actorId: admin.userId,
      action:
        input.hidden !== before.hidden
          ? input.hidden
            ? 'admin.application_standard_field_hidden'
            : 'admin.application_standard_field_restored'
          : 'admin.application_standard_field_updated',
      resource: 'application_field',
      resourceId: key,
      metadata: { key, required: input.required, hidden: input.hidden, relabelled: input.label !== null },
    });
    return this.list();
  }
}
