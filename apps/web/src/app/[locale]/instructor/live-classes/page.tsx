import { canEditCourse, InstructorCourseRowSchema, LiveClassListSchema } from '@obgyn/types';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { LiveClassList } from '@/components/live/live-class-list';
import { ScheduleFromList } from '@/components/live/schedule-from-list';
import { requireInstructor } from '@/lib/instructor-server';
import { apiGet } from '@/lib/server-api';

/** Every live class in the courses this instructor teaches: live now, upcoming, recent. */
export default async function InstructorLiveClassesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireInstructor(locale, '/instructor/live-classes');
  const [t, list, courses] = await Promise.all([
    getTranslations('Live'),
    apiGet('/instructor/live-classes', LiveClassListSchema, { auth: true }),
    apiGet('/instructor/courses', z.array(InstructorCourseRowSchema), { auth: true }),
  ]);
  // Classes can be scheduled in courses this person may edit (owner or editor).
  const schedulable = courses.filter((c) => canEditCourse(c.myRole) && c.status !== 'RETIRED').map((c) => ({ id: c.id, title: c.title }));
  const open = list.items.filter((c) => c.status === 'LIVE' || c.status === 'SCHEDULED');
  const past = list.items.filter((c) => c.status === 'ENDED' || c.status === 'CANCELLED').reverse();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold md:text-3xl">{t('staffTitle')}</h1>
          <p className="text-muted-foreground">{t('staffIntro')}</p>
        </div>
        <ScheduleFromList courses={schedulable} />
      </div>
      <section aria-labelledby="live-open" className="flex flex-col gap-3">
        <h2 id="live-open" className="text-lg font-semibold">{t('upcoming')}</h2>
        <LiveClassList items={open} staff />
      </section>
      {past.length ? (
        <section aria-labelledby="live-past" className="flex flex-col gap-3">
          <h2 id="live-past" className="text-lg font-semibold">{t('past')}</h2>
          <LiveClassList items={past} staff />
        </section>
      ) : null}
    </div>
  );
}
