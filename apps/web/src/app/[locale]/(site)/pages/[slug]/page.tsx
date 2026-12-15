import { ContentPageSchema } from '@obgyn/types';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ContentBlocks } from '@/components/content/content-blocks';
import { publicPageMetadata } from '@/lib/page-metadata';
import { ApiError, apiGet } from '@/lib/server-api';

type Props = { params: Promise<{ locale: string; slug: string }> };

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Loads a published page; null when it does not exist. Cached per request (metadata + page). */
const getPage = cache(async (locale: string, slug: string) => {
  try {
    return await apiGet(`/content/pages/${encodeURIComponent(slug)}?locale=${encodeURIComponent(locale)}`, ContentPageSchema, {
      trace: true,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
});

export async function generateMetadata({ params }: Props) {
  const { locale, slug } = await params;
  const page = SLUG.test(slug) ? await getPage(locale, slug) : null;
  return page ? publicPageMetadata(locale, `/pages/${slug}`, { title: page.title }) : {};
}

export default async function ContentPage({ params }: Props) {
  const { locale, slug } = await params;
  setRequestLocale(locale);
  if (!SLUG.test(slug)) notFound();
  const page = await getPage(locale, slug);
  if (!page) notFound();
  const t = await getTranslations('PublicContent');

  return (
    <article className="container section-gap max-w-3xl">
      <header className="mb-8">
        <h1 className="section-title">{page.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t('updated', { date: new Intl.DateTimeFormat(locale).format(new Date(page.updatedAt)) })}
        </p>
      </header>
      <ContentBlocks body={page.body} />
    </article>
  );
}
