import { LiveRegistrationInfoSchema } from '@obgyn/types';
import { setRequestLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { RegistrationForm } from '@/components/live/registration-form';
import { getMe } from '@/lib/catalog';
import { ApiError, apiGet } from '@/lib/server-api';

type Props = { params: Promise<{ locale: string; id: string }> };

export const metadata = { title: 'Register for a live class' };

/** LMS-13: the registration form of a live class (also where registrants edit or cancel). */
export default async function LiveRegistrationPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const here = `/${locale}/live/${id}/register`;
  const [info, me] = await Promise.all([
    apiGet(`/learn/live-classes/${id}/registration`, LiveRegistrationInfoSchema, {
      auth: true,
      onUnauthorized: 'throw',
    }).catch((error: unknown) => {
      if (!(error instanceof ApiError)) throw error;
      if (error.status === 401) redirect(`/${locale}/login?next=${encodeURIComponent(here)}`);
      const slug = (error.body as { courseSlug?: string } | null)?.courseSlug;
      if (error.status === 403 && slug) redirect(`/${locale}/courses/${slug}`);
      if (error.status === 403 || error.status === 404) notFound();
      throw error;
    }),
    getMe(),
  ]);
  return (
    <main id="main" className="min-h-0 flex-1 overflow-y-auto">
      <RegistrationForm initial={info} displayName={me?.displayName ?? ''} />
    </main>
  );
}
