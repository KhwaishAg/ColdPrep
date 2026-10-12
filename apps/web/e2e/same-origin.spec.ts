import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

/**
 * Same-origin deployment (one name; the web app forwards /backend to the API). Only runs against
 * a build made for it:
 *
 *   NEXT_PUBLIC_API_ORIGIN=/backend API_INTERNAL_URL=http://127.0.0.1:4000 pnpm build
 *   SAME_ORIGIN=true pnpm exec playwright test e2e/same-origin.spec.ts --project=desktop
 *
 * It is the whole of what a deployed student does first: create an account through the page,
 * finish onboarding, use something that needs the session and the API, sign out, sign back in.
 * Every request goes to one origin, so a broken forward, cookie or origin check shows here.
 */
test.describe('one name, API behind /backend', () => {
  test.skip(process.env.SAME_ORIGIN !== 'true', 'needs a same-origin build');
  test.use({ storageState: { cookies: [], origins: [] } });

  test('sign up, use the app, sign out and back in, all through one origin', async ({ page }) => {
    const origins = new Set<string>();
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (!url.pathname.startsWith('/_next') && !url.pathname.match(/\.(svg|png|ico|woff2?)$/)) {
        origins.add(url.origin);
      }
    });

    const email = `e2e-one-${randomUUID().slice(0, 12)}@example.test`;
    const password = 'playwright-placement-2026';
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('One Origin');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/dashboard$/);

    // Something that needs the session and the database.
    await page.goto('/applications');
    await page.getByRole('button', { name: 'Add application' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Company').fill('Same Origin Co');
    await dialog.getByLabel('Role').fill('Platform Intern');
    await dialog.getByRole('button', { name: /Add application|Save/ }).click();
    await expect(page.getByRole('row', { name: /Same Origin Co/ })).toBeVisible();

    // Sign out and back in.
    await page.request.post('/backend/auth/sign-out', { data: {} });
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/dashboard');

    // One origin, from first request to last.
    expect([...origins]).toEqual([new URL(page.url()).origin]);
  });
});
