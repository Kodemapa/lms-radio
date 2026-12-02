import { LiveClassroomSchema } from '@obgyn/types';
import { setRequestLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { Classroom } from '@/components/live/classroom';
import { ApiError, apiGet } from '@/lib/server-api';

type Props = { params: Promise<{ locale: string; id: string }> };

export const metadata = { title: 'Live class' };

/** The live classroom (Zoom meeting + real-time Q&A). Course staff and enrolled learners. */
export default async function LiveClassPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await apiGet(`/learn/live-classes/${id}`, LiveClassroomSchema, { auth: true, onUnauthorized: 'throw' }).catch((error: unknown) => {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/live/${id}`)}`);
    const body = error.body as { code?: string; courseSlug?: string } | null;
    if (error.status === 403 && body?.code === 'REGISTRATION_REQUIRED') redirect(`/${locale}/live/${id}/register`);
    const slug = body?.courseSlug;
    if (error.status === 403 && slug) redirect(`/${locale}/courses/${slug}`);
    if (error.status === 403 || error.status === 404) notFound();
    // Anything else (API restarting, network): the error page offers "Try again".
    throw error;
  });
  return <Classroom data={data} />;
}
