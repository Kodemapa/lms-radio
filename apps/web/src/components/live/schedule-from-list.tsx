'use client';

import { InstructorCourseSchema, type InstructorCourse } from '@obgyn/types';
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Select, toast } from '@obgyn/ui';
import { CalendarPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/instructor-api';
import { ScheduleDialog } from './schedule-dialog';

/**
 * Instructor → Live classes: schedule a class without opening the course first. Asks which
 * course (only courses the person may edit; skipped when there is just one), then opens the
 * same form as the course's Live classes tab.
 */
export function ScheduleFromList({ courses }: { courses: { id: string; title: string }[] }) {
  const t = useTranslations('Live');
  const tCommon = useTranslations('Common');
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const [loading, setLoading] = useState(false);
  const [course, setCourse] = useState<InstructorCourse | null>(null);

  if (courses.length === 0) return null;

  /** The form needs the course's LIVE_CLASS lessons, so load the course first. */
  const open = async (id: string) => {
    setLoading(true);
    try {
      setCourse(InstructorCourseSchema.parse(await api('GET', `instructor/courses/${id}`)));
      setPicking(false);
    } catch {
      toast.error(tCommon('genericError'));
    } finally {
      setLoading(false);
    }
  };

  const liveLessons = course
    ? course.chapters.flatMap((c) => c.lessons.filter((l) => l.kind === 'LIVE_CLASS').map((l) => ({ id: l.id, title: `${c.title} · ${l.title}` })))
    : [];

  return (
    <>
      <Button disabled={loading} onClick={() => (courses.length === 1 ? void open(courses[0]!.id) : setPicking(true))}>
        <CalendarPlus aria-hidden className="size-4" />
        {t('schedule')}
      </Button>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent closeLabel={tCommon('close')}>
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (courseId) void open(courseId);
            }}
          >
            <DialogHeader>
              <DialogTitle>{t('pickCourse.title')}</DialogTitle>
              <DialogDescription>{t('pickCourse.intro')}</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="schedule-course">{t('pickCourse.label')}</Label>
              <Select id="schedule-course" value={courseId} onChange={(e) => setCourseId(e.target.value)}>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPicking(false)}>
                {tCommon('cancel')}
              </Button>
              <Button type="submit" disabled={loading || !courseId}>
                {loading ? tCommon('loading') : t('pickCourse.continue')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {course ? (
        <ScheduleDialog
          key={course.id}
          courseId={course.id}
          existing={null}
          liveLessons={liveLessons}
          open
          onOpenChange={(isOpen) => !isOpen && setCourse(null)}
          onSaved={() => router.refresh()}
        />
      ) : null}
    </>
  );
}
