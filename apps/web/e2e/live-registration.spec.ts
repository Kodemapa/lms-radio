import { expect, test, type BrowserContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * Live-class registration (LMS-13), three browsers:
 * the instructor schedules an OPEN class with a seat limit and two questions → an enrolled
 * learner is sent from the classroom to the form, must answer the required question, and
 * registers → someone NOT enrolled finds the class on the course page and takes the last
 * seat → the instructor sees both (masked emails, enrolled yes/no) and downloads the CSV →
 * cancelling frees the seat.
 *
 * Needs a running web + API and accounts:
 *   E2E_LIVE_COURSE_ID, E2E_LIVE_COURSE_SLUG,
 *   E2E_INSTRUCTOR_EMAIL / _PASSWORD (owns the course),
 *   E2E_LEARNER_EMAIL / _PASSWORD (enrolled in it),
 *   E2E_GUEST_EMAIL / _PASSWORD (signed-in account NOT enrolled in it).
 */
const env = process.env;
const COURSE = env.E2E_LIVE_COURSE_ID ?? '';
const SLUG = env.E2E_LIVE_COURSE_SLUG ?? '';

async function signedIn(
  browser: import('@playwright/test').Browser,
  identifier: string,
  password: string,
): Promise<BrowserContext> {
  const context = await browser.newContext();
  const res = await context.request.post('/api/auth/login', {
    data: { identifier, password, deviceId: randomUUID() },
  });
  expect(res.ok(), `sign in ${identifier}: ${res.status()}`).toBeTruthy();
  return context;
}

test.describe('live class registration', () => {
  test.skip(
    !COURSE ||
      !SLUG ||
      !env.E2E_INSTRUCTOR_PASSWORD ||
      !env.E2E_LEARNER_PASSWORD ||
      !env.E2E_GUEST_PASSWORD,
    'Set E2E_LIVE_COURSE_ID, E2E_LIVE_COURSE_SLUG and the E2E_* accounts to run',
  );
  test.setTimeout(180_000);

  test('open class: form, seat limit, registrant list, cancel', async ({ browser }) => {
    const title = `Open webinar ${Date.now().toString(36)}`;

    // Instructor schedules an OPEN class: 2 seats, a required text question and a choice.
    const teacher = await (
      await signedIn(browser, env.E2E_INSTRUCTOR_EMAIL!, env.E2E_INSTRUCTOR_PASSWORD!)
    ).newPage();
    await teacher.goto(`/en/instructor/courses/${COURSE}`, { waitUntil: 'networkidle' });
    await teacher.getByRole('tab', { name: 'Live classes' }).click();
    await teacher.getByRole('button', { name: 'Schedule class' }).click();
    const form = teacher.getByRole('dialog');
    await form.getByLabel('Title').fill(title);
    await form.getByLabel('Who can join').selectOption('OPEN');
    await form.getByLabel('Seat limit').fill('2');
    await form.getByRole('button', { name: 'Add question' }).click();
    await form.getByLabel('Question 1').fill('Hospital');
    await form.getByLabel('Required').first().check();
    await form.getByRole('button', { name: 'Add question' }).click();
    await form.getByLabel('Question 2').fill('Training level');
    await form.getByLabel('Answer type').nth(1).selectOption('SELECT');
    await form.getByLabel('Choices').fill('Resident\nConsultant');
    await form.getByRole('button', { name: 'Schedule class' }).click();
    const row = teacher.locator('li').filter({ hasText: title });
    await expect(row.getByText('0 of 2 seats taken')).toBeVisible();
    const classId = (await row.getByRole('link', { name: /Open classroom/ }).getAttribute('href'))!
      .split('/')
      .pop()!;

    // Enrolled learner: the classroom sends them to the form; the required question is enforced.
    const learner = await (
      await signedIn(browser, env.E2E_LEARNER_EMAIL!, env.E2E_LEARNER_PASSWORD!)
    ).newPage();
    // Wait for hydration: a click before React loads would submit the form natively.
    await learner.goto(`/en/live/${classId}`, { waitUntil: 'networkidle' });
    await expect(learner).toHaveURL(new RegExp(`/live/${classId}/register$`));
    await expect(learner.getByText('2 seats left')).toBeVisible();
    await learner.getByRole('button', { name: 'Register', exact: true }).click();
    await expect(learner.getByText('Please answer this question.')).toBeVisible();
    await learner.getByLabel(/Hospital/).fill('KIMS Bengaluru');
    await learner.getByLabel(/Training level/).selectOption('Resident');
    await learner.getByRole('button', { name: 'Register', exact: true }).click();
    await expect(learner.getByText("You're registered", { exact: true })).toBeVisible();
    await learner.getByRole('link', { name: 'Open classroom' }).click();
    await expect(learner.getByText('Your registration')).toBeVisible();

    // Not enrolled: finds the class on the course page and takes the last seat.
    const guest = await (
      await signedIn(browser, env.E2E_GUEST_EMAIL!, env.E2E_GUEST_PASSWORD!)
    ).newPage();
    await guest.goto(`/en/courses/${SLUG}`, { waitUntil: 'networkidle' });
    const open = guest.locator('section', {
      has: guest.getByRole('heading', { name: 'Open live sessions' }),
    });
    await open
      .locator('li')
      .filter({ hasText: title })
      .getByRole('link', { name: 'Register' })
      .click();
    await expect(guest.getByText('1 seat left')).toBeVisible();
    await guest.waitForLoadState('networkidle');
    await guest.getByLabel(/Hospital/).fill('AIIMS Delhi');
    await guest.getByRole('button', { name: 'Register', exact: true }).click();
    await expect(guest.getByText("You're registered", { exact: true })).toBeVisible();

    // Instructor: both registrants, masked emails, enrolled yes/no, CSV.
    await teacher.reload({ waitUntil: 'networkidle' });
    await teacher.getByRole('tab', { name: 'Live classes' }).click();
    const row2 = teacher.locator('li').filter({ hasText: title });
    await expect(row2.getByText('2 of 2 seats taken')).toBeVisible();
    await row2.getByRole('button', { name: 'Registrations' }).click();
    const table = teacher.getByRole('dialog').getByRole('table');
    await expect(table).toContainText('KIMS Bengaluru');
    await expect(table).toContainText('AIIMS Delhi');
    await expect(table).not.toContainText(env.E2E_LEARNER_EMAIL!);
    const csv = await teacher.request.get(
      `/api/proxy/instructor/live-classes/${classId}/registrations/export`,
    );
    expect(csv.ok()).toBeTruthy();
    expect(await csv.text()).toContain('AIIMS Delhi');

    // Cancelling frees the seat.
    await guest.getByRole('button', { name: 'Cancel registration' }).first().click();
    await guest.getByRole('dialog').getByRole('button', { name: 'Cancel registration' }).click();
    await expect(guest.getByText('1 seat left')).toBeVisible();
  });
});
