import { expect, test, type Locator, type Page } from '@playwright/test';
import { randomInt, randomUUID } from 'node:crypto';
import { signIn } from './sign-in';

/**
 * Creating accounts with a temporary password:
 * - Admin → Users: "Add user" (learner) and "Add instructor", with a show/hide eye on the password.
 * - Instructor → Courses: "Add user" (learner).
 * - Admin → Course review: "Create course" opens the new-course form.
 * Learners created here are deleted again (admin delete) at the end.
 *
 * Needs a running web + API and two accounts:
 * E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD and E2E_INSTRUCTOR_EMAIL / E2E_INSTRUCTOR_PASSWORD
 * (locally: the dev logins in docs/DEV-LOGINS.md).
 */
const env = process.env;
const created: { name: string; email: string }[] = [];

function newLearner() {
  const id = randomUUID().slice(0, 8);
  return { name: `E2E Learner ${id}`, email: `e2e-learner-${id}@example.test`, mobile: `9${randomInt(100_000_000, 999_999_999)}` };
}

/** The temporary password is hidden; the eye shows it and hides it again. */
async function checkEyeToggle(dialog: Locator, password: string): Promise<void> {
  const field = dialog.getByLabel('Temporary password', { exact: false }).first();
  await field.fill(password);
  await expect(field).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: 'Show password' }).click();
  await expect(field).toHaveAttribute('type', 'text');
  await expect(field).toHaveValue(password);
  await dialog.getByRole('button', { name: 'Hide password' }).click();
  await expect(field).toHaveAttribute('type', 'password');
}

async function createLearner(page: Page): Promise<{ name: string; email: string }> {
  const learner = newLearner();
  await page.getByRole('button', { name: 'Add user' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create a learner account' });
  await dialog.getByLabel('Full name').fill(learner.name);
  await dialog.getByLabel('Email address').fill(learner.email);
  await dialog.getByLabel('Mobile number').fill(learner.mobile);
  // Learners have no professional headline.
  await expect(dialog.getByLabel('Professional headline')).toHaveCount(0);
  await checkEyeToggle(dialog, 'Temporary1pass');
  await dialog.getByRole('button', { name: 'Add user' }).click();
  await expect(page.getByText('Learner account created. Share the temporary password privately.')).toBeVisible();
  await expect(dialog).toBeHidden();
  created.push(learner);
  return learner;
}

test.describe('create accounts and courses from the admin and instructor screens', () => {
  test.skip(
    !env.E2E_ADMIN_EMAIL || !env.E2E_ADMIN_PASSWORD || !env.E2E_INSTRUCTOR_EMAIL || !env.E2E_INSTRUCTOR_PASSWORD,
    'Set E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD, E2E_INSTRUCTOR_EMAIL and E2E_INSTRUCTOR_PASSWORD to run',
  );
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(90_000);

  test('admin: add a user, eye on the instructor password, create course from Course review', async ({ page }) => {
    await signIn(page.request, env.E2E_ADMIN_EMAIL, env.E2E_ADMIN_PASSWORD);
    await page.goto('/en/admin/users', { waitUntil: 'networkidle' });

    await page.getByRole('button', { name: 'Add instructor' }).click();
    const instructorDialog = page.getByRole('dialog', { name: 'Create an instructor account' });
    await checkEyeToggle(instructorDialog, 'Temporary1pass');
    await instructorDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(instructorDialog).toBeHidden();

    const learner = await createLearner(page);
    // The list refreshes and shows the new learner.
    await page.locator('#admin-users-search').fill(learner.name);
    await expect(page.getByRole('row').filter({ hasText: learner.name })).toContainText('Learner');

    await page.goto('/en/admin/courses/review', { waitUntil: 'networkidle' });
    await page.getByRole('link', { name: 'Create course' }).click();
    await expect(page).toHaveURL(/\/en\/instructor\/courses\/new$/);
  });

  test('instructor: add a user from Courses', async ({ page }) => {
    await signIn(page.request, env.E2E_INSTRUCTOR_EMAIL, env.E2E_INSTRUCTOR_PASSWORD);
    await page.goto('/en/instructor/courses', { waitUntil: 'networkidle' });
    await createLearner(page);
  });

  test.afterAll(async ({ request }) => {
    if (created.length === 0) return;
    await signIn(request, env.E2E_ADMIN_EMAIL, env.E2E_ADMIN_PASSWORD);
    for (const { email } of created) {
      const list = await request.get(`/api/proxy/admin/users?q=${encodeURIComponent(email)}`);
      const items = ((await list.json()) as { items: { id: string }[] }).items;
      for (const user of items) {
        await request.delete(`/api/proxy/admin/users/${user.id}`, { data: { reason: 'E2E test cleanup' } });
      }
    }
  });
});
