import { describe, expect, it } from 'vitest';
import { buildLlmsTxt } from './llms-txt';

describe('buildLlmsTxt', () => {
  const base = {
    siteUrl: 'https://example.org',
    locale: 'en',
    name: 'GIFS e-LMS',
    description: 'Obstetrics & gynaecology learning',
    pages: [{ label: 'Courses', path: '/courses' }],
    courses: [],
    policies: [],
  };

  it('starts with the name and summary, then lists pages with absolute links', () => {
    const text = buildLlmsTxt(base);
    expect(text.startsWith('# GIFS e-LMS\n\n> Obstetrics & gynaecology learning\n')).toBe(true);
    expect(text).toContain('## Pages\n\n- [Courses](https://example.org/en/courses)');
    expect(text).not.toContain('## Courses');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('lists courses with their summary on one line, and policies as optional', () => {
    const text = buildLlmsTxt({
      ...base,
      courses: [{ slug: 'fetal-biometry', title: 'Fetal  Biometry', shortDescription: 'Measure\nBPD and HC.' }],
      policies: [{ slug: 'privacy', title: 'Privacy' }],
    });
    expect(text).toContain('- [Fetal Biometry](https://example.org/en/courses/fetal-biometry): Measure BPD and HC.');
    expect(text).toContain('## Optional\n\n- [Privacy](https://example.org/en/pages/privacy)');
  });
});
