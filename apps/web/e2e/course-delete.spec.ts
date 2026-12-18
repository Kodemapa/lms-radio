import { expect, test } from '@playwright/test';
import { signIn } from './sign-in';

/**
 * The owner deletes a draft from the course editor and lands on My courses.
 * Needs a running web + API and an admin account: E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD.
 */
const env = process.env;

test.describe('delete a draft course from its editor', () => {
  test.skip(!env.E2E_ADMIN_EMAIL || !env.E2E_ADMIN_PASSWORD, 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to run');
  test.setTimeout(120_000);

  test('Delete course removes it and goes back to My courses', async ({ page }) => {
    await signIn(page.request, env.E2E_ADMIN_EMAIL, env.E2E_ADMIN_PASSWORD);
    const title = `E2E delete ${Date.now()}`;
    const res = await page.request.post('/api/proxy/instructor/courses', { data: { title } });
    expect(res.ok()).toBeTruthy();
    const { id } = (await res.json()) as { id: string };
    try {
      await page.goto(`/en/instructor/courses/${id}`, { waitUntil: 'networkidle' });
      await page.getByRole('button', { name: 'Delete course' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete course' }).click();
      await expect(page).toHaveURL(/\/en\/instructor\/courses$/, { timeout: 30_000 });
      await expect(page.getByText(title)).toHaveCount(0);
      expect((await page.request.get(`/api/proxy/instructor/courses/${id}`)).status()).toBe(404);
    } finally {
      await page.request.delete(`/api/proxy/instructor/courses/${id}`);
    }
  });
});
