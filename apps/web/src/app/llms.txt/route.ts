import { PublicPageRefSchema } from '@obgyn/types';
import { getTranslations } from 'next-intl/server';
import { z } from 'zod';
import { routing } from '@/i18n/routing';
import { API_URL } from '@/lib/env';
import { buildLlmsTxt } from '@/lib/llms-txt';
import { getSiteIdentity } from '@/lib/page-metadata';
import { SITE_URL } from '@/lib/site-settings';
import { publishedCourses } from '@/lib/sitemap-entries';

export const revalidate = 3600;

/** /llms.txt for AI assistants; follows the admin's search-indexing switch like robots.txt. */
export async function GET() {
  const locale = routing.defaultLocale;
  const site = await getSiteIdentity(locale);
  if (!site.settings.allowIndexing) return new Response('Not found\n', { status: 404 });

  const [t, courses, policies] = await Promise.all([
    getTranslations({ locale }),
    publishedCourses().catch((error) => {
      console.error('llms.txt: course list unavailable', error);
      return [];
    }),
    fetch(`${API_URL}/content/pages`, { headers: { accept: 'application/json' }, next: { revalidate: 3600 } })
      .then(async (response) => (response.ok ? z.array(PublicPageRefSchema).parse(await response.json()) : []))
      .catch(() => []),
  ]);
  const slugs = [...new Set(policies.map((page) => page.slug))];

  const body = buildLlmsTxt({
    siteUrl: SITE_URL,
    locale,
    name: site.appName,
    description: site.description,
    pages: [
      { label: t('Courses.title'), path: '/courses' },
      { label: t('Simulators.title'), path: '/simulators' },
      { label: t('Instructors.title'), path: '/instructors' },
      { label: t('PublicContent.faqTitle'), path: '/faq' },
      { label: t('BecomeInstructor.title'), path: '/become-instructor' },
      { label: t('Contact.title'), path: '/contact' },
    ],
    courses,
    policies: slugs.map((slug) => ({ slug, title: slug.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) })),
  });
  return new Response(body, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
}
