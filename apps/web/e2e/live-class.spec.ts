import { type Browser, expect, test, type BrowserContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Live class, instructor + learner in two browsers (development mock meeting):
 * start → join → Q&A both ways → quiz launched → Start Quiz opens the quiz BESIDE the meeting
 * in the same tab (the meeting keeps running) → submit → the classroom confirms → back to Q&A →
 * attendance and quiz score recorded → class ended for everyone.
 *
 * Needs a running web + API (mock Zoom mode) and accounts:
 *   E2E_LIVE_COURSE_ID, E2E_INSTRUCTOR_EMAIL, E2E_INSTRUCTOR_PASSWORD,
 *   E2E_LEARNER_EMAIL, E2E_LEARNER_PASSWORD (learner enrolled in the course, which has a
 *   practice quiz with questions). Optional E2E_INSTRUCTOR_DEVICE_ID / E2E_LEARNER_DEVICE_ID
 *   reuse an already-bound device when MAX_DEVICES_PER_USER is reached.
 */
const env = process.env;
const COURSE = env.E2E_LIVE_COURSE_ID ?? '';

async function signIn(context: BrowserContext, identifier: string, password: string, deviceId: string | undefined) {
  const res = await context.request.post('/api/auth/login', { data: { identifier, password, deviceId: deviceId || randomUUID() } });
  expect(res.ok(), `sign in ${identifier}: ${res.status()}`).toBeTruthy();
}

const meeting = (page: Page) => page.getByText('Development mock meeting').first();

test.describe('live class', () => {
  test.skip(!COURSE || !env.E2E_LEARNER_PASSWORD || !env.E2E_INSTRUCTOR_PASSWORD, 'Set E2E_LIVE_COURSE_ID and E2E_* accounts to run');
  test.setTimeout(180_000);

  test('classroom, real-time Q&A, quiz in a new tab without leaving the meeting, attendance', async ({ browser }) => {
    const teacherCtx = await browser.newContext();
    // Learners may watch only in the desktop (or Android) app: the learner's browser carries the
    // desktop app's user-agent mark, as the Electron app does.
    const learnerCtx = await browser.newContext({ userAgent: `${await defaultUserAgent(browser)} GIFSDesktop/e2e` });
    await signIn(teacherCtx, env.E2E_INSTRUCTOR_EMAIL!, env.E2E_INSTRUCTOR_PASSWORD!, env.E2E_INSTRUCTOR_DEVICE_ID);
    await signIn(learnerCtx, env.E2E_LEARNER_EMAIL!, env.E2E_LEARNER_PASSWORD!, env.E2E_LEARNER_DEVICE_ID);
    const teacher = await teacherCtx.newPage();
    const learner = await learnerCtx.newPage();
    // Connectivity: every classroom poll and heartbeat must succeed for the whole run.
    const broken: string[] = [];
    for (const page of [teacher, learner]) {
      page.on('response', (r) => {
        if (/\/(state|heartbeat)(\?|$)/.test(r.url()) && !r.ok()) broken.push(`${r.status()} ${r.url()}`);
      });
    }

    // Schedule through the same BFF the course tab uses.
    const created = await teacher.request.post(`/api/proxy/instructor/courses/${COURSE}/live-classes`, {
      data: { title: `E2E live class ${Date.now()}`, startsAt: new Date(Date.now() + 60_000).toISOString(), durationMin: 30 },
    });
    expect(created.ok()).toBeTruthy();
    const { id } = (await created.json()) as { id: string };
    test.info().annotations.push({ type: 'liveClassId', description: id });

    // Learner waits in the classroom before the start.
    await learner.goto(`/en/live/${id}`);
    await expect(learner.getByText("The class hasn't started yet")).toBeVisible();

    // Instructor starts (and joins as host).
    await teacher.goto(`/en/live/${id}`);
    await teacher.getByRole('button', { name: 'Start class' }).click();
    await expect(meeting(teacher)).toBeVisible();

    // The learner's page learns about the start by itself (long poll) and joins.
    await learner.getByRole('button', { name: 'Join class' }).click();
    await expect(meeting(learner)).toBeVisible();
    // The moving watermark is over the meeting.
    await expect(learner.getByTestId('watermark')).toBeAttached();

    // Q&A in real time, both ways.
    await learner.getByLabel('Ask a question').fill('Is a baseline of 150 bpm normal?');
    await learner.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(teacher.getByText('Is a baseline of 150 bpm normal?')).toBeVisible({ timeout: 5_000 });
    await teacher.getByRole('button', { name: 'Answer', exact: true }).first().click();
    await teacher.getByLabel('Your answer').fill('Yes: the normal baseline is 110–160 bpm.');
    await teacher.getByRole('button', { name: 'Send answer' }).click();
    await expect(learner.getByText('Yes: the normal baseline is 110–160 bpm.')).toBeVisible({ timeout: 5_000 });

    // Instructor launches a quiz from the course's quizzes.
    await teacher.getByRole('tab', { name: 'Quiz' }).click();
    const pick = teacher.locator('#live-quiz-pick');
    await expect(pick.locator('option:not([disabled])').nth(1)).toBeAttached();
    const value = await pick.locator('option:not([disabled])').nth(1).getAttribute('value');
    await pick.selectOption(value!);
    await teacher.getByRole('button', { name: 'Launch quiz' }).click();

    // Learner: prompt → Start Quiz opens the quiz beside the meeting, in the same tab.
    const start = learner.getByRole('button', { name: 'Start Quiz' });
    await expect(start).toBeVisible({ timeout: 5_000 });
    await start.click();
    expect(learnerCtx.pages()).toHaveLength(1);
    const panel = learner.getByRole('complementary');
    await expect(panel.getByRole('button', { name: 'Submit quiz' }).first()).toBeVisible();
    await expect(meeting(learner)).toBeVisible();
    await expect(learner.getByText('You left the meeting')).toHaveCount(0);

    // Answer the first question and submit (the rest count as unanswered).
    await panel.locator('label:has(input)').first().click();
    await panel.getByRole('button', { name: 'Submit quiz' }).first().click();
    await learner.getByRole('alertdialog').or(learner.getByRole('dialog')).getByRole('button', { name: 'Submit quiz' }).click();
    await expect(panel.getByText(/You scored \d+%/)).toBeVisible();
    await expect(learner.getByText(/Quiz submitted: you scored \d+%/)).toBeVisible();

    // Back to Q&A: the meeting never stopped.
    await panel.getByRole('button', { name: 'Back to Q&A' }).click();
    await expect(meeting(learner)).toBeVisible();
    await expect(learner.getByRole('button', { name: 'Start Quiz' })).toHaveCount(0);

    // Attendance: the learner is present, with time recorded and the quiz score.
    await expect
      .poll(async () => {
        const report = (await (await teacher.request.get(`/api/proxy/instructor/live-classes/${id}/attendance`)).json()) as {
          rows: { present: boolean; durationSec: number; quizScores: (number | null)[]; firstJoinAt: string | null }[];
        };
        const row = report.rows.find((r) => r.firstJoinAt);
        return !!row && row.present && row.quizScores[0] !== null;
      }, { timeout: 30_000 })
      .toBe(true);

    // Instructor ends the class for everyone.
    await teacher.getByRole('button', { name: 'End class' }).click();
    await teacher.getByRole('alertdialog').or(teacher.getByRole('dialog')).getByRole('button', { name: 'End class' }).click();
    await expect(learner.getByText('This class has ended')).toBeVisible({ timeout: 10_000 });
    const final = (await (await teacher.request.get(`/api/proxy/instructor/live-classes/${id}/attendance`)).json()) as {
      rows: { durationSec: number; percent: number; lastLeaveAt: string | null; firstJoinAt: string | null }[];
    };
    const row = final.rows.find((r) => r.firstJoinAt)!;
    expect(row.durationSec).toBeGreaterThan(0);
    expect(row.lastLeaveAt).not.toBeNull();

    expect(broken, 'classroom polls / heartbeats that failed').toEqual([]);
    await teacherCtx.close();
    await learnerCtx.close();
  });
});

/** The browser's own user agent (so only the desktop mark is added). */
async function defaultUserAgent(browser: Browser): Promise<string> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const ua = await page.evaluate(() => navigator.userAgent);
  await ctx.close();
  return ua;
}
