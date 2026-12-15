import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { signIn } from './sign-in';

/**
 * Course setup steps open in order: a new course (title only) can't move past
 * "Course details" until its required details are saved, whether by "Next step"
 * or by clicking a later step. The course is deleted at the end.
 *
 * Needs a running web + API and E2E_INSTRUCTOR_EMAIL / E2E_INSTRUCTOR_PASSWORD.
 */
const env = process.env;

test.describe('course setup steps', () => {
  test.skip(!env.E2E_INSTRUCTOR_EMAIL || !env.E2E_INSTRUCTOR_PASSWORD, 'Set E2E_INSTRUCTOR_EMAIL and E2E_INSTRUCTOR_PASSWORD to run');
  test.setTimeout(90_000);

  test('a step with missing required fields blocks the next ones', async ({ page }) => {
    await signIn(page.request, env.E2E_INSTRUCTOR_EMAIL, env.E2E_INSTRUCTOR_PASSWORD);

    await page.goto('/en/instructor/courses/new', { waitUntil: 'networkidle' });
    await page.getByLabel('Course title').fill(`E2E steps ${randomUUID().slice(0, 6)}`);
    await page.getByRole('button', { name: 'Create course' }).click();
    await page.waitForURL(/\/en\/instructor\/courses\/[0-9a-f-]{36}$/);
    const courseId = page.url().split('/').pop()!;

    try {
      const steps = page.getByRole('tablist', { name: 'Course setup steps' });
      const details = steps.getByRole('tab', { name: /Course details/ });
      await expect(details).toHaveAttribute('aria-selected', 'true');

      // "Next step" stays on Course details and lists what is missing.
      await page.getByRole('button', { name: 'Next step' }).click();
      const alert = page.getByRole('alert').filter({ hasText: 'Fill in and save these before going to the next step' });
      await expect(alert).toBeVisible();
      await expect(alert).toContainText('short description');
      await expect(alert).toContainText('Choose a category');
      await expect(alert).toContainText('thumbnail');
      await expect(alert).toContainText('learners will learn');
      await expect(details).toHaveAttribute('aria-selected', 'true');

      // Jumping ahead by clicking a later step is stopped the same way.
      await steps.getByRole('tab', { name: /Pricing/ }).click();
      await expect(details).toHaveAttribute('aria-selected', 'true');
      await expect(alert).toBeVisible();

      // Required fields carry the red asterisk.
      await expect(page.locator('label[for="short"]')).toContainText('*');
      await expect(page.locator('label[for="category"]')).toContainText('*');
    } finally {
      await page.request.delete(`/api/proxy/instructor/courses/${courseId}`);
    }
  });
});
