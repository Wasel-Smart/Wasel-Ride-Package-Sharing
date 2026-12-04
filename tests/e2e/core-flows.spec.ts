import { expect, test } from '@playwright/test';
import { seedDemoSession } from '../../e2e/helpers/session';

test.beforeEach(async ({ page }) => {
  await seedDemoSession(page, 'en');
});

test('find ride confirms the local-fallback booking outcome clearly @smoke', async ({ page }) => {
  await page.goto('/app/find-ride');
  await expect(page.getByTestId('find-ride-search')).toBeVisible();
  await page.getByTestId('find-ride-search').click();
  await page.getByRole('button', { name: /view details/i }).first().click();
  await page.getByRole('button', { name: /^reserve seat$/i }).click();
  // Modal auto-closes on successful booking; status banner surfaces on the page
  await expect(page.getByRole('status')).toContainText(/request sent|seat confirmed/i, { timeout: 10000 });
  await expect(page.getByRole('heading', { name: /trip details/i })).not.toBeVisible();
});

test('offer ride posts a connected trip @smoke', async ({ page }) => {
  await page.goto('/app/offer-ride');
  await expect(page.getByTestId('offer-ride-step-1')).toBeVisible();
  await page.locator('input[type="date"]').fill(new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
  await page.getByTestId('offer-ride-step-1').click();
  await page.getByPlaceholder(/toyota camry 2023/i).fill('Toyota Camry 2024');
  await page.getByTestId('offer-ride-step-2').click();
  await page.getByTestId('offer-ride-submit').click();
  await expect(page.getByRole('heading', { name: /ride offer is live/i })).toBeVisible();
});

test('bus flow reports an unavailable secure reservation clearly', async ({ page }) => {
  await page.goto('/app/bus');
  await expect(page.getByText(/reserve your seat/i)).toBeVisible();
  await page.getByRole('button', { name: /reserve seat/i }).click();
  await expect(
    page.getByRole('status').filter({ hasText: /session expired|could not be confirmed/i }),
  ).toBeVisible();
});

test('packages flow creates tracking @smoke', async ({ page }) => {
  await page.goto('/app/packages');
  await page.getByTestId('package-recipient-name').fill('Receiver Test');
  await page.getByTestId('package-recipient-phone').fill('+962790000888');
  await page.getByTestId('package-create-request').click();
  await expect(page.getByRole('heading', { name: /package request created/i })).toBeVisible();
  await expect(page.getByText('Tracking ID', { exact: true })).toBeVisible();
  // The handoff is now two separate codes (pickup for the driver, delivery for the receiver).
  await expect(page.getByText('Pickup code (give to driver)', { exact: true })).toBeVisible();
  await expect(page.getByText('Delivery code (give to receiver)', { exact: true })).toBeVisible();
  // Local/demo sessions mint both codes client-side, so neither may read "Pending creation".
  await expect(page.getByText(/pending creation/i)).toHaveCount(0);
});

test('wallet stays available in local fallback mode @smoke', async ({ page }) => {
  await page.goto('/app/wallet');
  await expect(page.getByText(/wallet unavailable/i)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /wasel wallet/i })).toBeVisible();
  await expect(page.getByText(/^Available$/i)).toBeVisible();
});
