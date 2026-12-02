import { LiveQuizPaperSchema } from '@obgyn/types';
import { setRequestLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { LiveQuiz } from '@/components/live/live-quiz';
import { ApiError, apiGet } from '@/lib/server-api';

type Props = { params: Promise<{ locale: string; id: string; launchId: string }> };

export const metadata = { title: 'Live quiz' };

/**
 * A quiz launched during a live class. Opened in its own tab by Start Quiz, so the meeting
 * in the classroom tab is never interrupted. Uses the same sign-in session (no new device).
 */
export default async function LiveQuizPage({ params }: Props) {
  const { locale, id, launchId } = await params;
  setRequestLocale(locale);
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(launchId)) notFound();
  const paper = await apiGet(`/learn/quiz-launches/${launchId}`, LiveQuizPaperSchema, { auth: true, onUnauthorized: 'throw' }).catch((error: unknown) => {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/live/${id}/quiz/${launchId}`)}`);
    if (error.status === 403 || error.status === 404) notFound();
    // Anything else (API restarting, network): the error page offers "Try again", and the
    // answers already given are kept in this browser.
    throw error;
  });
  if (paper.liveClassId !== id) notFound();
  return <LiveQuiz key={paper.launchId} initial={paper} />;
}
