'use client';

import {
  canEditCourse,
  ownsCourse,
  submissionProblems,
  type CategoryNode,
  type InstructorCourse,
  type SubmissionProblem,
} from '@obgyn/types';
import { Button, Progress, Tabs, TabsContent, TabsList, TabsTrigger } from '@obgyn/ui';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Lock, Pencil } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { DeleteCourseButton } from '../delete-course-button';
import { StatusBadge } from '../status-badge';
import { DetailsTab } from './details-tab';

/**
 * Each tab's code loads when the tab is first opened, so the editor opens fast
 * (the curriculum, question bank and reports are large). Details is the usual
 * first tab, so it ships with the page.
 */
function TabLoading() {
  return (
    <div role="status" aria-busy="true" className="mt-6 flex flex-col gap-3">
      <div className="h-10 w-1/3 animate-pulse rounded-xl bg-muted" />
      <div className="h-32 animate-pulse rounded-2xl bg-muted" />
      <div className="h-32 animate-pulse rounded-2xl bg-muted" />
    </div>
  );
}
const CurriculumTab = dynamic(() => import('./curriculum-tab').then((m) => m.CurriculumTab), { loading: TabLoading });
const BankTab = dynamic(() => import('./bank-tab').then((m) => m.BankTab), { loading: TabLoading });
const EntranceTab = dynamic(() => import('./entrance-tab').then((m) => m.EntranceTab), { loading: TabLoading });
const CertificateTab = dynamic(() => import('./certificate-tab').then((m) => m.CertificateTab), { loading: TabLoading });
const PricingTab = dynamic(() => import('./pricing-tab').then((m) => m.PricingTab), { loading: TabLoading });
const PublishTab = dynamic(() => import('./publish-tab').then((m) => m.PublishTab), { loading: TabLoading });
const StudentsTab = dynamic(() => import('../teaching/students-tab').then((m) => m.StudentsTab), { loading: TabLoading });
const ReportsTab = dynamic(() => import('../teaching/reports-tab').then((m) => m.ReportsTab), { loading: TabLoading });
const AnalyticsTab = dynamic(() => import('../teaching/analytics-tab').then((m) => m.AnalyticsTab), { loading: TabLoading });
const TeamTab = dynamic(() => import('../teaching/team-tab').then((m) => m.TeamTab), { loading: TabLoading });
const LiveClassesTab = dynamic(() => import('../../live/live-classes-tab').then((m) => m.LiveClassesTab), { loading: TabLoading });
const TrashTab = dynamic(() => import('../teaching/trash-tab').then((m) => m.TrashTab), { loading: TabLoading });

type BuildTab =
  'details' | 'curriculum' | 'bank' | 'entrance' | 'pricing' | 'certDesign' | 'publish';
type TeachTab = 'live' | 'students' | 'reports' | 'analytics' | 'team' | 'trash';
type Tab = BuildTab | TeachTab;
const BUILD_TABS: BuildTab[] = [
  'details',
  'curriculum',
  'bank',
  'entrance',
  'pricing',
  'certDesign',
  'publish',
];
const TEACH_TABS: TeachTab[] = ['live', 'students', 'reports', 'analytics', 'team', 'trash'];
/**
 * What each setup step must have before the next step opens: the same checks
 * "Submit for review" runs, placed on the step where they are filled in.
 * Question bank, entrance test and certificate design are optional.
 * (PC-PNDT wording can be anywhere, so it stays on the Publish step.)
 */
const STEP_REQUIREMENTS: Partial<Record<BuildTab, SubmissionProblem[]>> = {
  details: ['TITLE', 'SHORT_DESCRIPTION', 'CATEGORY', 'THUMBNAIL', 'LEARNINGS'],
  curriculum: ['NO_LESSONS', 'QUIZ_EMPTY', 'ASSIGNMENT_EMPTY', 'MEDIA_MISSING'],
  pricing: ['PRICING'],
};

/** Owner-only build steps; the rest of the build tabs need edit rights. */
const OWNER_TABS = new Set<Tab>(['pricing', 'publish']);

/**
 * Course builder (Details → Curriculum → Pricing → Publish, like the previous
 * site) plus the course team's teaching tools. Tabs follow the viewer's role:
 * graders see only teaching tabs; editors see everything but pricing/publish.
 */
export function CourseEditor({
  initial,
  categories,
  myUserId,
  initialTab,
}: {
  initial: InstructorCourse;
  categories: CategoryNode[];
  myUserId: string | null;
  /** From ?tab=, e.g. returning from a student's report. */
  initialTab?: string;
}) {
  const t = useTranslations('Instructor');
  const [course, setCourse] = useState(initial);
  const canEdit = canEditCourse(course.myRole);
  const isOwner = ownsCourse(course.myRole);
  const buildTabs = useMemo(() => (canEdit ? BUILD_TABS.filter((tab) => isOwner || !OWNER_TABS.has(tab)) : []), [canEdit, isOwner]);
  const teachTabs = TEACH_TABS.filter((tab) => tab !== 'trash' || canEdit);
  const allowed: Tab[] = [...buildTabs, ...teachTabs];
  const [tab, setTab] = useState<Tab>(
    initialTab && allowed.includes(initialTab as Tab)
      ? (initialTab as Tab)
      : canEdit
        ? 'details'
        : 'students',
  );
  // Keep the selected step / tab visible in the sideways-scrolling rows on phones.
  const stepList = useRef<HTMLDivElement>(null);
  const tabList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const list of [stepList.current, tabList.current]) {
      list?.querySelector('[data-state="active"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [tab]);
  // The setup step shown in the progress card: the open one, or the last one opened while
  // a teaching tab (Students, Reports…) is showing.
  const [lastStep, setLastStep] = useState<BuildTab>(buildTabs.includes(tab as BuildTab) ? (tab as BuildTab) : (buildTabs[0] ?? 'details'));
  useEffect(() => {
    if (buildTabs.includes(tab as BuildTab)) setLastStep(tab as BuildTab);
  }, [tab, buildTabs]);
  const stepIndex = Math.max(0, buildTabs.indexOf(lastStep));
  const onStep = buildTabs.includes(tab as BuildTab);
  const locked = course.status === 'IN_REVIEW' || course.status === 'RETIRED';

  // Steps open in order: a later step stays shut while an earlier one misses something it
  // needs (checked on what is saved). Going back is always allowed; a locked course is
  // read-only, so nothing is gated there.
  const problems = useMemo(
    () =>
      submissionProblems({
        ...course,
        chapters: course.chapters.map((chapter) => ({
          ...chapter,
          lessons: chapter.lessons.map((lesson) => ({ ...lesson, media: lesson.media })),
        })),
      }).problems,
    [course],
  );
  const missingFor = (step: BuildTab) =>
    locked ? [] : (STEP_REQUIREMENTS[step] ?? []).filter((problem) => problems.includes(problem));
  /** The step to stop at on the way to `target`, if one before it is incomplete. */
  const blockerBefore = (target: Tab): BuildTab | null => {
    const index = buildTabs.indexOf(target as BuildTab);
    if (index < 0) return null;
    return buildTabs.slice(0, index).find((step) => missingFor(step).length > 0) ?? null;
  };
  /** The step whose missing items are listed (after a blocked "Next step" or step click). */
  const [stoppedAt, setStoppedAt] = useState<BuildTab | null>(null);
  const goTo = (target: Tab) => {
    const blocker = blockerBefore(target);
    if (blocker) {
      setStoppedAt(blocker);
      setTab(blocker);
      return;
    }
    setStoppedAt(null);
    setTab(target);
  };
  const stillMissing = stoppedAt && stoppedAt === tab ? missingFor(stoppedAt) : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <StatusBadge status={course.status} label={t(`status.${course.status}`)} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-bold md:text-3xl">{course.title}</h1>
          {/* The owner's drafts, like the bin in My courses; the API refuses a course with students. */}
          {isOwner && course.status === 'DRAFT' ? (
            <DeleteCourseButton id={course.id} title={course.title} variant="button" />
          ) : null}
        </div>
      </div>
      {locked ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/30 dark:text-amber-100"
        >
          <Lock aria-hidden className="size-4 shrink-0" />
          {t('editor.locked')}
        </p>
      ) : course.status === 'PUBLISHED' && canEdit ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl bg-primary-light p-3 text-sm text-primary"
        >
          <Pencil aria-hidden className="size-4 shrink-0" />
          {t('editor.publishedNotice')}
        </p>
      ) : null}

      <Tabs value={tab} onValueChange={(value) => goTo(value as Tab)}>
        {buildTabs.length ? (
          <section aria-labelledby="setup-progress" className="flex flex-col gap-3 surface p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p id="setup-progress" className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-medium text-muted-foreground">
                  {t('editor.stepOf', { current: stepIndex + 1, total: buildTabs.length })}
                </span>
                <span className="text-lg font-semibold">{t(`editor.tabs.${lastStep}`)}</span>
              </p>
              <div className="flex gap-2">
                {onStep ? (
                  <>
                    <Button variant="outline" size="sm" disabled={stepIndex === 0} onClick={() => goTo(buildTabs[stepIndex - 1]!)}>
                      <ArrowLeft aria-hidden className="size-4" />
                      {t('editor.previousStep')}
                    </Button>
                    {stepIndex < buildTabs.length - 1 ? (
                      <Button size="sm" onClick={() => goTo(buildTabs[stepIndex + 1]!)}>
                        {t('editor.nextStep')}
                        <ArrowRight aria-hidden className="size-4" />
                      </Button>
                    ) : null}
                  </>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => setTab(lastStep)}>
                    {t('editor.backToSetup')}
                  </Button>
                )}
              </div>
            </div>
            {stillMissing.length > 0 ? (
              <div role="alert" className="flex gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
                <div className="flex flex-col gap-1">
                  <p className="font-medium">{t('editor.stepIncomplete')}</p>
                  <ul className="list-disc ps-5">
                    {stillMissing.map((problem) => (
                      <li key={problem}>{t(`editor.problems.${problem}`, { matches: '' })}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
            <Progress
              value={((stepIndex + 1) / buildTabs.length) * 100}
              aria-label={t('editor.stepOf', { current: stepIndex + 1, total: buildTabs.length })}
            />
            {/* The steps themselves: click any to jump there. Phones scroll sideways. */}
            <TabsList
              ref={stepList}
              aria-label={t('editor.setupSteps')}
              className="snap-x bg-transparent p-0 [mask-image:linear-gradient(90deg,#000_85%,transparent)] lg:flex-wrap lg:[mask-image:none]"
            >
              {buildTabs.map((value, index) => {
                const passed = index < stepIndex;
                return (
                  <TabsTrigger key={value} value={value} className="shrink-0 snap-start px-2.5 text-sm">
                    <span
                      className={`me-2 inline-flex size-5 items-center justify-center rounded-full border text-[11px] ${passed ? 'border-primary bg-primary text-primary-foreground' : 'border-current'}`}
                    >
                      {passed ? <Check aria-hidden className="size-3" /> : index + 1}
                    </span>
                    {t(`editor.tabs.${value}`)}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </section>
        ) : null}
        {/* Teaching tools: their own row under the setup steps. */}
        <TabsList
          ref={tabList}
          aria-label={t('editor.manageTabs')}
          className={`snap-x [mask-image:linear-gradient(90deg,#000_85%,transparent)] lg:flex-wrap lg:[mask-image:none] ${buildTabs.length ? 'mt-4' : ''}`}
        >
          {teachTabs.map((value) => (
            <TabsTrigger key={value} value={value} className="shrink-0 snap-start">
              {t(`editor.tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        {course.myRole === 'ADMIN' ? (
          <p className="mt-3 text-sm text-muted-foreground">{t('editor.adminViewOnly')}</p>
        ) : !isOwner ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {t('editor.yourRole', { role: t(`editor.roles.${course.myRole}`) })}
          </p>
        ) : null}
        <TabsContent value="details">
          <DetailsTab
            course={course}
            categories={categories}
            locked={locked}
            onSaved={(updated) => {
              setCourse(updated);
              // Move on once the details are complete; otherwise say what is still missing.
              const { problems: left } = submissionProblems(updated);
              // (`updated`, not the state above, which still holds the course before saving.)
              if (STEP_REQUIREMENTS.details!.some((problem) => left.includes(problem))) {
                setStoppedAt('details');
              } else {
                setStoppedAt(null);
                setTab('curriculum');
              }
            }}
          />
        </TabsContent>
        <TabsContent value="curriculum">
          <CurriculumTab course={course} locked={locked} onChange={setCourse} />
        </TabsContent>
        <TabsContent value="bank">
          <BankTab courseId={course.id} locked={locked} />
        </TabsContent>
        <TabsContent value="entrance">
          <EntranceTab courseId={course.id} locked={locked} />
        </TabsContent>
        <TabsContent value="certDesign">
          <CertificateTab course={course} locked={locked} onCourseChange={setCourse} />
        </TabsContent>
        <TabsContent value="pricing">
          <PricingTab course={course} locked={locked} onSaved={setCourse} />
        </TabsContent>
        <TabsContent value="publish">
          <PublishTab course={course} onChange={setCourse} />
        </TabsContent>
        <TabsContent value="live">
          <LiveClassesTab course={course} canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="students">
          <StudentsTab courseId={course.id} />
        </TabsContent>
        <TabsContent value="reports">
          <ReportsTab courseId={course.id} />
        </TabsContent>
        <TabsContent value="analytics">
          <AnalyticsTab courseId={course.id} />
        </TabsContent>
        <TabsContent value="team">
          <TeamTab courseId={course.id} myRole={course.myRole} myUserId={myUserId} />
        </TabsContent>
        <TabsContent value="trash">
          <TrashTab courseId={course.id} locked={locked} onChange={setCourse} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
