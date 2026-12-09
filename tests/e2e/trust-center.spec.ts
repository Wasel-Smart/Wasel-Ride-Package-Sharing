/**
 * E2E: Trust Center flows.
 * Covers trust score display, verification steps, and Driver mode.
 */
import { test, expect } from '@playwright/test';
import { seedDemoSession } from '../../e2e/helpers/session';

test.describe('Trust Center', () => {
  test('unauthenticated access shows the protected preview', async ({ page }) => {
    await page.goto('/app/trust');
    await expect(
      page.getByRole('main').getByRole('heading', { level: 1 }),
    ).toBeVisible();
  });

  test('trust score is visible for verified user', async ({ page }) => {
    await seedDemoSession(page);
    await page.goto('/app/trust');
    await expect(page.getByText(/trust score|درجة الثقة|verification|التحقق/i).first()).toBeVisible();
  });

  test('verification steps are listed', async ({ page }) => {
    await seedDemoSession(page);
    await page.goto('/app/trust');
    await expect(page.getByText(/phone|هاتف|email|بريد|documents|مستندات/i).first()).toBeVisible();
  });

  test('Driver document submission is accessible for a driver', async ({ page }) => {
    await seedDemoSession(page);
    await page.goto('/app/trust');
    await expect(
      page.getByRole('button', { name: /submit documents|إرسال الوثائق/i }),
    ).toBeVisible();
  });

  test('Trust Center renders in Arabic', async ({ page }) => {
    await seedDemoSession(page, 'ar');
    await page.goto('/app/trust');
    await expect(page.getByText(/درجة الثقة|التحقق|وضع السائق/i).first()).toBeVisible();
  });
});
