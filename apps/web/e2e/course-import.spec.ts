import { expect, test } from '@playwright/test';
import path from 'node:path';
import { signIn } from './sign-in';

/**
 * Bulk course import, happy path: an instructor uploads the shipped example workbook on
 * Instructor → Courses, sees the dry-run plan, imports, and opens a new draft.
 * The courses it created are deleted again at the end.
 *
 * Needs a running web + API, the seeded "fetal-medicine" category, and an instructor
 * account: E2E_INSTRUCTOR_EMAIL / E2E_INSTRUCTOR_PASSWORD (locally: instructor@example.com
 * with the password set by db:configure-dev-passwords, see docs/DEV-LOGINS.md).
 */
const env = process.env;
const EXAMPLE = path.resolve(__dirname, '../public/templates/course-import-example.xlsx');

test.describe('bulk course import', () => {
  test.skip(!env.E2E_INSTRUCTOR_EMAIL || !env.E2E_INSTRUCTOR_PASSWORD, 'Set E2E_INSTRUCTOR_EMAIL and E2E_INSTRUCTOR_PASSWORD to run');
  test.setTimeout(120_000);

  test('upload the template, review the plan, import, open a draft', async ({ page }) => {
    await signIn(page.request, env.E2E_INSTRUCTOR_EMAIL, env.E2E_INSTRUCTOR_PASSWORD);
    await page.goto('/en/instructor/courses', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Import from Excel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import courses from Excel' });
    await expect(dialog.getByRole('link', { name: 'Download template (.xlsx)' })).toHaveAttribute('href', '/templates/course-import-template.xlsx');

    await dialog.getByLabel(/^Choose an Excel file/).setInputFiles(EXAMPLE);

    // Dry run: both example courses listed (new, or updates if a previous run left them).
    const plan = dialog.getByRole('table', { name: 'What the import will change' });
    await expect(plan).toBeVisible();
    await expect(plan.getByRole('row').filter({ hasText: 'Certificate Course in Fetal Medicine' })).toContainText(/New draft|Updates draft/);
    // Its two lessons: added on a first run, updated on a re-run; nothing removed either way.
    await expect(plan.getByRole('row').filter({ hasText: 'Basics of Obstetric Ultrasound' })).toContainText(/(2 new · 0 updated|0 new · 2 updated) · 0 removed/);

    await dialog.getByRole('button', { name: 'Import 2 courses' }).click();
    await expect(dialog.getByText('2 courses imported')).toBeVisible();

    const links = dialog.getByRole('link', { name: /^Open/ });
    await expect(links).toHaveCount(2);
    const ids = await links.evaluateAll((anchors) => anchors.map((a) => (a as HTMLAnchorElement).href.split('/').pop()!));

    await links.filter({ hasText: 'Certificate Course in Fetal Medicine' }).click();
    // Generous: a dev server compiles the editor page on first open.
    await expect(page).toHaveURL(new RegExp(`/instructor/courses/${ids[0]}$`), { timeout: 30_000 });
    // The example rows have no thumbnail_url, so the setup steps stop on Course details
    // until one is uploaded; everything else in the details came from the sheet.
    await page.getByRole('tab', { name: /Curriculum/ }).click();
    const missing = page.getByRole('alert').filter({ hasText: 'Fill in and save these before going to the next step' });
    await expect(missing.getByRole('listitem')).toHaveText(['Upload a course thumbnail.']);
    // The lessons are there all the same.
    const saved = (await (await page.request.get(`/api/proxy/instructor/courses/${ids[0]}`)).json()) as {
      chapters: { lessons: { title: string }[] }[];
    };
    expect(saved.chapters.flatMap((chapter) => chapter.lessons.map((lesson) => lesson.title))).toContain('Nuchal translucency: technique');

    for (const id of ids) {
      const res = await page.request.delete(`/api/proxy/instructor/courses/${id}`);
      expect([200, 204]).toContain(res.status());
    }
  });
});

/** Needs an admin account: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD. */
test.describe('bulk course import by an admin', () => {
  test.skip(!env.E2E_ADMIN_EMAIL || !env.E2E_ADMIN_PASSWORD, 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run');
  test.setTimeout(120_000);

  test('imported courses show on Course review at once', async ({ page }) => {
    await signIn(page.request, env.E2E_ADMIN_EMAIL, env.E2E_ADMIN_PASSWORD);
    await page.goto('/en/admin/courses/review', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Import from Excel' }).click();
    const dialog = page.getByRole('dialog', { name: 'Import courses from Excel' });
    await dialog.getByLabel(/^Choose an Excel file/).setInputFiles(EXAMPLE);
    await dialog.getByRole('button', { name: 'Import 2 courses' }).click();
    await expect(dialog.getByText('2 courses imported')).toBeVisible();
    const ids = await dialog
      .getByRole('link', { name: /^Open/ })
      .evaluateAll((anchors) => anchors.map((a) => (a as HTMLAnchorElement).href.split('/').pop()!));
    try {
      await dialog.getByRole('button', { name: 'Close' }).last().click();
      // No reload: the list refreshes when the dialog closes.
      const list = page.getByRole('region', { name: 'Imported courses' });
      for (const id of ids) {
        const link = list.getByRole('table').locator(`a[href$="/instructor/courses/${id}"]`);
        await expect(link).toBeVisible({ timeout: 30_000 });
      }
    } finally {
      for (const id of ids) {
        const res = await page.request.delete(`/api/proxy/instructor/courses/${id}`);
        expect([200, 204]).toContain(res.status());
      }
    }
  });
});
