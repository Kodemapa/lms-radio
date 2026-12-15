import { describe, expect, it } from 'vitest';
import {
  InstructorApplicationInputSchema,
  LESSON_ATTACHMENT_TYPES,
  LessonInputSchema,
  MAX_LESSON_ATTACHMENTS,
  missingStandardAnswers,
  resolveStandardApplicationFields,
  StandardApplicationFieldUpdateSchema,
} from './instructor.js';

const application = {
  headline: 'Consultant obstetrician',
  qualifications: 'MS (OBG)',
  experienceYears: 4,
  registrationNumber: null,
  bio: 'I have taught residents fetal medicine and ultrasound for many years at a teaching hospital.',
  answers: {},
};

describe('InstructorApplicationInputSchema', () => {
  it('accepts fractional years of experience', () => {
    for (const years of [0, 0.2, 0.5, 1.75, 60]) {
      expect(InstructorApplicationInputSchema.safeParse({ ...application, experienceYears: years }).success).toBe(true);
    }
  });

  it('rejects more than two decimals, negatives and over 60', () => {
    for (const years of [0.125, -1, 60.5]) {
      expect(InstructorApplicationInputSchema.safeParse({ ...application, experienceYears: years }).success).toBe(false);
    }
  });

  it('allows empty built-in answers (required is an admin setting) but keeps minimum lengths', () => {
    expect(
      InstructorApplicationInputSchema.safeParse({ ...application, headline: '', bio: '', experienceYears: null }).success,
    ).toBe(true);
    expect(InstructorApplicationInputSchema.safeParse({ ...application, headline: 'Dr' }).success).toBe(false);
    expect(InstructorApplicationInputSchema.safeParse({ ...application, bio: 'Too short' }).success).toBe(false);
  });
});

describe('resolveStandardApplicationFields', () => {
  it('returns the shipped defaults in form order when nothing is saved', () => {
    expect(resolveStandardApplicationFields(undefined)).toEqual([
      { key: 'headline', label: null, helpText: null, required: true, hidden: false },
      { key: 'qualifications', label: null, helpText: null, required: true, hidden: false },
      { key: 'experienceYears', label: null, helpText: null, required: true, hidden: false },
      { key: 'registrationNumber', label: null, helpText: null, required: false, hidden: false },
      { key: 'bio', label: null, helpText: null, required: true, hidden: false },
    ]);
  });

  it('applies saved settings and ignores malformed entries', () => {
    const fields = resolveStandardApplicationFields({
      bio: { label: 'About you', helpText: null, required: false, hidden: true },
      headline: { required: 'yes' },
      unknown: { label: 'x', helpText: null, required: true, hidden: false },
    });
    expect(fields.find((field) => field.key === 'bio')).toEqual({
      key: 'bio',
      label: 'About you',
      helpText: null,
      required: false,
      hidden: true,
    });
    expect(fields.find((field) => field.key === 'headline')?.required).toBe(true);
    expect(fields).toHaveLength(5);
  });
});

describe('StandardApplicationFieldUpdateSchema', () => {
  it('turns blank wording into null (use the built-in label)', () => {
    expect(StandardApplicationFieldUpdateSchema.parse({ label: '  ', helpText: '', required: true, hidden: false })).toEqual({
      label: null,
      helpText: null,
      required: true,
      hidden: false,
    });
  });

  it('rejects a one-letter label', () => {
    expect(StandardApplicationFieldUpdateSchema.safeParse({ label: 'A', helpText: null, required: true, hidden: false }).success).toBe(false);
  });
});

describe('missingStandardAnswers', () => {
  const fields = resolveStandardApplicationFields({
    bio: { label: null, helpText: null, required: true, hidden: true },
    registrationNumber: { label: null, helpText: null, required: true, hidden: false },
  });

  it('flags required, shown questions left empty', () => {
    expect(
      missingStandardAnswers(fields, { ...application, headline: ' ', experienceYears: null, registrationNumber: null, bio: '' }),
    ).toEqual({ headline: 'REQUIRED', experienceYears: 'REQUIRED', registrationNumber: 'REQUIRED' });
  });

  it('never requires a hidden question, and accepts 0 years', () => {
    expect(missingStandardAnswers(fields, { ...application, experienceYears: 0, registrationNumber: 'MMC 1234', bio: '' })).toEqual({});
  });
});

describe('LessonInputSchema reference files', () => {
  const lesson = {
    title: 'Logbook',
    description: null,
    kind: 'ASSIGNMENT',
    isPreview: false,
    mediaAssetId: null,
    skippable: false,
    passPercent: null,
    instructions: 'Upload ten scans.',
    points: 10,
    submissionKinds: ['IMAGE'],
  };
  const id = '6f1c2a3b-0000-4000-8000-000000000001';

  it('is optional: leaving it out keeps the current files', () => {
    const parsed = LessonInputSchema.parse(lesson);
    expect(parsed.attachmentAssetIds).toBeUndefined();
  });

  it(`takes up to ${MAX_LESSON_ATTACHMENTS} file ids`, () => {
    expect(LessonInputSchema.safeParse({ ...lesson, attachmentAssetIds: [id] }).success).toBe(true);
    expect(LessonInputSchema.safeParse({ ...lesson, attachmentAssetIds: Array(MAX_LESSON_ATTACHMENTS + 1).fill(id) }).success).toBe(false);
    expect(LessonInputSchema.safeParse({ ...lesson, attachmentAssetIds: ['not-a-uuid'] }).success).toBe(false);
  });

  it('allows PDF and images only (what the protected viewers show)', () => {
    expect([...LESSON_ATTACHMENT_TYPES]).toEqual(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
  });
});
