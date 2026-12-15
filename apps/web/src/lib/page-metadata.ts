import 'server-only';
import { type Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { buildPageMetadata, type PageSeo } from './seo';
import { getPublicSiteSettings } from './site-settings';

/** Brand name, home title, default description and preview image, as the locale layout uses them. */
export async function getSiteIdentity(locale: string) {
  const [t, settings] = await Promise.all([getTranslations({ locale, namespace: 'Common' }), getPublicSiteSettings()]);
  const appName = t('appName');
  return {
    settings,
    appName,
    homeTitle: settings.seoTitle || `${appName} · ${t('tagline')}`,
    description: settings.seoDescription || t('tagline'),
    image: settings.ogImageUrl || undefined,
  };
}

/** Title, description, canonical link and link-preview tags for a public page. */
export async function publicPageMetadata(locale: string, path: string, page: PageSeo = {}): Promise<Metadata> {
  return buildPageMetadata(locale, path, page, await getSiteIdentity(locale));
}
