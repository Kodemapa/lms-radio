import { effectivePricePaise, type CourseDetail, type Faq, type SiteSettings } from '@obgyn/types';
import { type Metadata } from 'next';
import { routing } from '@/i18n/routing';

/**
 * Search-engine helpers for public pages: canonical/hreflang links and schema.org JSON-LD.
 * Pure functions (no fetching) so they can be unit-tested; pages pass in what they loaded.
 */

/**
 * Canonical URL and language alternates for a public page. URLs are relative: Next.js
 * resolves them against `metadataBase` (SITE_URL), set in the locale layout.
 * `path` is the page path without the locale, e.g. '' (home) or '/courses/fetal-biometry'.
 * Query strings (filters, search) are left out on purpose: those views share one canonical.
 */
export function pageAlternates(locale: string, path: string): NonNullable<Metadata['alternates']> {
  const languages: Record<string, string> = Object.fromEntries(
    routing.locales.map((code) => [code, `/${code}${path}`]),
  );
  languages['x-default'] = `/${routing.defaultLocale}${path}`;
  return { canonical: `/${locale}${path}`, languages };
}

export type PageSeo = {
  /** Page title without the brand; omitted on the home page, which uses the site default. */
  title?: string;
  description?: string | null;
  /** Absolute or site-relative image for link previews; falls back to the site image. */
  image?: string | null;
};

/**
 * Full metadata for a public page. Next.js replaces (not merges) a parent's `openGraph`
 * and `twitter` objects, so each page sets them in full, or every page would share the
 * home page's preview title.
 */
export function buildPageMetadata(
  locale: string,
  path: string,
  page: PageSeo,
  site: { appName: string; homeTitle: string; description: string; image?: string },
): Metadata {
  // A title that already names the brand ("Teach on GIFS e-LMS") is not suffixed again.
  const hasBrand = !!page.title && page.title.includes(site.appName);
  const title = page.title ? (hasBrand ? page.title : `${page.title} · ${site.appName}`) : site.homeTitle;
  const description = page.description?.trim() || site.description;
  const image = page.image || site.image;
  const images = image ? [{ url: image }] : undefined;
  return {
    ...(page.title ? { title: hasBrand ? { absolute: page.title } : page.title } : {}),
    description,
    alternates: pageAlternates(locale, path),
    openGraph: { siteName: site.appName, title, description, url: `/${locale}${path}`, locale, type: 'website', images },
    twitter: { card: images ? 'summary_large_image' : 'summary', title, description, images: images?.map((i) => i.url) },
  };
}

type JsonLd = Record<string, unknown>;

/** Who runs the site: helps search engines and AI answers attribute brand queries. */
export function organizationJsonLd(siteUrl: string, name: string, description: string, settings: SiteSettings): JsonLd {
  return withoutEmpty({
    '@context': 'https://schema.org',
    '@type': 'EducationalOrganization',
    '@id': `${siteUrl}/#organization`,
    name,
    description,
    url: siteUrl,
    image: settings.ogImageUrl || undefined,
    email: settings.supportEmail || undefined,
    telephone: settings.supportPhone || undefined,
    address: settings.address ? { '@type': 'PostalAddress', streetAddress: settings.address, addressCountry: 'IN' } : undefined,
  });
}

/** The site itself, with the course search as its search action. */
export function websiteJsonLd(siteUrl: string, locale: string, name: string): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name,
    url: `${siteUrl}/${locale}`,
    inLanguage: locale,
    publisher: { '@id': `${siteUrl}/#organization` },
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: `${siteUrl}/${locale}/courses?q={search_term_string}` },
      'query-input': 'required name=search_term_string',
    },
  };
}

/** Converts seconds to an ISO 8601 duration, e.g. 5400 → "PT1H30M". */
export function isoDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return `PT${hours ? `${hours}H` : ''}${minutes || !hours ? `${minutes}M` : ''}`;
}

/** schema.org Course, eligible for Google's course rich results. */
export function courseJsonLd(
  siteUrl: string,
  locale: string,
  course: CourseDetail,
  imageUrl: string | undefined,
): JsonLd {
  const url = `${siteUrl}/${locale}/courses/${course.slug}`;
  return withoutEmpty({
    '@context': 'https://schema.org',
    '@type': 'Course',
    '@id': `${url}#course`,
    name: course.title,
    description: course.metaDescription || course.shortDescription || course.title,
    url,
    image: imageUrl,
    inLanguage: course.language || locale,
    educationalLevel: course.level,
    keywords: course.tags.length ? course.tags.join(', ') : undefined,
    teaches: course.learnings.length ? course.learnings : undefined,
    coursePrerequisites: course.requirements.length ? course.requirements : undefined,
    provider: { '@id': `${siteUrl}/#organization` },
    offers: {
      '@type': 'Offer',
      category: course.price.isFree ? 'Free' : 'Paid',
      price: effectivePricePaise(course.price) / 100,
      priceCurrency: 'INR',
      url,
      availability: 'https://schema.org/InStock',
    },
    hasCourseInstance: withoutEmpty({
      '@type': 'CourseInstance',
      courseMode: 'Online',
      courseWorkload: course.totalDurationSec > 0 ? isoDuration(course.totalDurationSec) : undefined,
      instructor: course.instructor
        ? {
            '@type': 'Person',
            name: course.instructor.displayName,
            url: `${siteUrl}/${locale}/instructors/${course.instructor.id}`,
          }
        : undefined,
    }),
    aggregateRating:
      course.rating.count > 0 && course.rating.average !== null
        ? { '@type': 'AggregateRating', ratingValue: course.rating.average, ratingCount: course.rating.count, bestRating: 5 }
        : undefined,
  });
}

/** FAQ page markup; only published FAQs reach the page, so all are listed. */
export function faqJsonLd(faqs: Pick<Faq, 'question' | 'answer'>[]): JsonLd | null {
  if (!faqs.length) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  };
}

/** Breadcrumb trail; `items` are [name, absolute URL] from the top level down. */
export function breadcrumbJsonLd(items: { name: string; url: string }[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: item.url })),
  };
}

/**
 * Serialises JSON-LD for a <script> tag. `<` is escaped so text from the CMS (a course
 * title containing "</script>") can never end the tag early.
 */
export function serializeJsonLd(data: JsonLd | JsonLd[]): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

function withoutEmpty(data: JsonLd): JsonLd {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined && value !== ''));
}
