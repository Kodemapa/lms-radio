import { SiteSettingsSchema, type CourseDetail } from '@obgyn/types';
import { describe, expect, it } from 'vitest';
import {
  breadcrumbJsonLd,
  buildPageMetadata,
  courseJsonLd,
  faqJsonLd,
  isoDuration,
  organizationJsonLd,
  pageAlternates,
  serializeJsonLd,
} from './seo';

const SITE = 'https://example.org';
const site = { appName: 'GIFS e-LMS', homeTitle: 'GIFS e-LMS · OBG learning', description: 'Site description', image: 'https://cdn.example.org/og.png' };

const course: CourseDetail = {
  id: '00000000-0000-4000-8000-000000000001',
  slug: 'fetal-biometry',
  title: 'Fetal Biometry',
  shortDescription: 'Measure BPD, HC, AC and FL.',
  level: 'INTERMEDIATE' as CourseDetail['level'],
  language: 'en',
  category: { slug: 'ultrasound', name: 'Ultrasound' },
  instructor: { id: '00000000-0000-4000-8000-000000000002', displayName: 'Dr A', headline: null, avatarAssetId: null },
  thumbnailAssetId: null,
  lessonCount: 10,
  studentCount: 5,
  totalDurationSec: 5400,
  price: { isFree: false, pricePaise: 199900, discountPricePaise: 149900 },
  rating: { average: 4.5, count: 12 },
  publishedAt: '2026-11-01T00:00:00.000Z',
  description: '',
  tags: ['biometry', 'ultrasound'],
  learnings: ['Plane selection'],
  requirements: [],
  certificateEnabled: true,
  entranceTest: null,
  previewAssetId: null,
  metaTitle: null,
  metaDescription: null,
  chapters: [],
};

describe('pageAlternates', () => {
  it('gives the locale page as canonical, with language and x-default alternates', () => {
    expect(pageAlternates('en', '/courses')).toEqual({
      canonical: '/en/courses',
      languages: { en: '/en/courses', 'x-default': '/en/courses' },
    });
    expect(pageAlternates('en', '').canonical).toBe('/en');
  });
});

describe('buildPageMetadata', () => {
  it('sets the page title, its own preview tags and the canonical', () => {
    const meta = buildPageMetadata('en', '/faq', { title: 'FAQ', description: 'Answers' }, site);
    expect(meta.title).toBe('FAQ');
    expect(meta.description).toBe('Answers');
    expect(meta.alternates?.canonical).toBe('/en/faq');
    expect(meta.openGraph).toMatchObject({ title: 'FAQ · GIFS e-LMS', url: '/en/faq', siteName: 'GIFS e-LMS', images: [{ url: site.image }] });
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image', title: 'FAQ · GIFS e-LMS' });
  });

  it('uses the site defaults on the home page and when the page has no description or image', () => {
    const meta = buildPageMetadata('en', '', { description: '  ' }, { ...site, image: undefined });
    expect(meta.title).toBeUndefined();
    expect(meta.description).toBe('Site description');
    expect(meta.openGraph).toMatchObject({ title: site.homeTitle, images: undefined });
    expect(meta.twitter).toMatchObject({ card: 'summary' });
  });

  it("prefers the page's own image", () => {
    const meta = buildPageMetadata('en', '/courses/x', { title: 'X', image: '/api/files/abc' }, site);
    expect(meta.openGraph).toMatchObject({ images: [{ url: '/api/files/abc' }] });
  });
});

describe('isoDuration', () => {
  it.each([
    [5400, 'PT1H30M'],
    [3600, 'PT1H'],
    [600, 'PT10M'],
    [0, 'PT0M'],
  ])('%i s → %s', (seconds, expected) => expect(isoDuration(seconds)).toBe(expected));
});

describe('courseJsonLd', () => {
  it('describes the course with price in rupees, workload, instructor and rating', () => {
    const data = courseJsonLd(SITE, 'en', course, 'https://example.org/api/files/t');
    expect(data).toMatchObject({
      '@type': 'Course',
      name: 'Fetal Biometry',
      description: 'Measure BPD, HC, AC and FL.',
      url: 'https://example.org/en/courses/fetal-biometry',
      image: 'https://example.org/api/files/t',
      keywords: 'biometry, ultrasound',
      offers: { price: 1499, priceCurrency: 'INR', category: 'Paid' },
      hasCourseInstance: { courseMode: 'Online', courseWorkload: 'PT1H30M', instructor: { name: 'Dr A' } },
      aggregateRating: { ratingValue: 4.5, ratingCount: 12 },
    });
    expect(data).not.toHaveProperty('coursePrerequisites');
  });

  it('marks free courses and leaves out a rating nobody has given', () => {
    const data = courseJsonLd(SITE, 'en', { ...course, price: { ...course.price, isFree: true }, rating: { average: null, count: 0 } }, undefined);
    expect(data).toMatchObject({ offers: { price: 0, category: 'Free' } });
    expect(data).not.toHaveProperty('aggregateRating');
    expect(data).not.toHaveProperty('image');
  });
});

describe('organizationJsonLd', () => {
  it('includes only the contact details the admin filled in', () => {
    const settings = SiteSettingsSchema.parse({ supportEmail: 'help@example.org', address: 'Navi Mumbai' });
    const data = organizationJsonLd(SITE, 'GIFS e-LMS', 'desc', settings);
    expect(data).toMatchObject({ '@type': 'EducationalOrganization', email: 'help@example.org', address: { addressCountry: 'IN' } });
    expect(data).not.toHaveProperty('telephone');
  });
});

describe('faqJsonLd and breadcrumbJsonLd', () => {
  it('builds FAQPage questions, and nothing when there are no FAQs', () => {
    expect(faqJsonLd([])).toBeNull();
    expect(faqJsonLd([{ question: 'Q?', answer: 'A.' }])).toMatchObject({
      '@type': 'FAQPage',
      mainEntity: [{ name: 'Q?', acceptedAnswer: { text: 'A.' } }],
    });
  });

  it('numbers breadcrumb items from 1', () => {
    const data = breadcrumbJsonLd([{ name: 'Courses', url: `${SITE}/en/courses` }, { name: 'X', url: `${SITE}/en/courses/x` }]);
    expect(data.itemListElement).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Courses', item: `${SITE}/en/courses` },
      { '@type': 'ListItem', position: 2, name: 'X', item: `${SITE}/en/courses/x` },
    ]);
  });
});

describe('serializeJsonLd', () => {
  it('escapes "<" so CMS text cannot close the script tag', () => {
    const json = serializeJsonLd({ name: '</script><script>alert(1)</script>' });
    expect(json).not.toContain('<');
    expect(JSON.parse(json).name).toBe('</script><script>alert(1)</script>');
  });
});
