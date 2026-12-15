import { type Metadata } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Bricolage_Grotesque, Geist } from 'next/font/google';
import { notFound } from 'next/navigation';
import { Toaster } from '@obgyn/ui';
import { type ReactNode } from 'react';
import { ChunkReloadScript } from '@/components/layout/chunk-reload';
import { NavigationLoader } from '@/components/layout/navigation-progress';
import { RouterCacheSync } from '@/components/layout/router-cache-sync';
import { ThemeScript } from '@/components/theme/theme-script';
import { routing } from '@/i18n/routing';
import { getSiteIdentity } from '@/lib/page-metadata';
import { getPublicSiteSettings, SITE_URL } from '@/lib/site-settings';
import '../globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-geist', display: 'swap' });
// Rounded, friendly display face for landing-page headings.
const display = Bricolage_Grotesque({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
});

type Props = { children: ReactNode; params: Promise<{ locale: string }> };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: Omit<Props, 'children'>): Promise<Metadata> {
  const { locale } = await params;
  // The short brand name ends every page title ("Courses · GIFS e-LMS"). The admin's SEO
  // title is the full home-page title, so it is the default only, never the suffix.
  // Public pages override these with their own (lib/page-metadata.ts); signed-in areas keep them.
  const { settings, appName, homeTitle, description, image } = await getSiteIdentity(locale);
  const images = image ? [{ url: image }] : undefined;
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: homeTitle, template: `%s · ${appName}` },
    description,
    openGraph: { siteName: appName, title: homeTitle, description, locale, type: 'website', images },
    twitter: {
      card: images ? 'summary_large_image' : 'summary',
      title: homeTitle,
      description,
      images: images?.map((image) => image.url),
    },
    ...(settings.allowIndexing ? {} : { robots: { index: false, follow: false } }),
  };
}

export default async function LocaleLayout({ children, params }: Props) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const [t, settings] = await Promise.all([getTranslations('Common'), getPublicSiteSettings()]);

  return (
    // suppressHydrationWarning: the theme script sets data-theme on <html> before React loads,
    // and browser extensions (e.g. Scribe) add attributes too. Only this element is affected.
    <html
      lang={locale}
      className={`${geist.variable} ${display.variable}`}
      suppressHydrationWarning
    >
      <head>
        <ThemeScript defaultTheme={settings.defaultTheme} />
        <ChunkReloadScript />
      </head>
      <body className="flex min-h-dvh flex-col bg-background font-sans text-foreground antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          {t('skipToContent')}
        </a>
        <NextIntlClientProvider>
          {/* Inside the provider: the loader's "Loading…" label is translated. */}
          {/* No Suspense wrapper: the loader no longer reads search params (see the component). */}
          <NavigationLoader />
          {/* Clears the client-side page cache after saves (see staleTimes in next.config.ts). */}
          <RouterCacheSync />
          {children}
          {/* Action confirmations ("Saved", "Deleted") from any page. */}
          <Toaster closeLabel={t('close')} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
