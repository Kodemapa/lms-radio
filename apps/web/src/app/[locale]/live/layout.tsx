import { getTranslations, setRequestLocale } from 'next-intl/server';
import { type ReactNode } from 'react';
import { Brand } from '@/components/layout/brand';
import { NotificationBell } from '@/components/layout/notification-bell';
import { UserMenu } from '@/components/layout/user-menu';
import { ThemeToggle } from '@/components/theme/theme-toggle';
import { getMe } from '@/lib/catalog';

// Per-user pages (the classroom and its quiz tab).
export const dynamic = 'force-dynamic';
export const metadata = { robots: { index: false, follow: false } };

/** Live classroom and live quiz tab: a slim header so the meeting gets the screen. */
export default async function LiveLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const [me, t] = await Promise.all([getMe(), getTranslations('Common')]);
  return (
    <div className="flex h-dvh min-h-0 flex-col bg-background">
      <header className="site-header shrink-0">
        <div className="flex h-14 items-center justify-between gap-4 px-3 lg:px-5">
          <Brand name={t('appName')} />
          <div className="flex items-center gap-1.5 sm:gap-3">
            {me ? <NotificationBell /> : null}
            <ThemeToggle />
            {me ? (
              <UserMenu
                user={me}
                labels={{
                  myLearning: t('myLearning'),
                  wishlist: t('wishlist'),
                  account: t('account'),
                  instructorDashboard: t('instructorDashboard'),
                  adminDashboard: t('adminDashboard'),
                  becomeInstructor: t('becomeInstructor'),
                  signOut: t('signOut'),
                  myAccount: t('myAccount'),
                }}
              />
            ) : null}
          </div>
        </div>
      </header>
      <main id="main" className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {children}
      </main>
    </div>
  );
}
