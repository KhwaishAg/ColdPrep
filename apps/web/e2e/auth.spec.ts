import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

/**
 * Acceptance criterion §12.1, first clause:
 *
 *   "Given a new user, they can create an account, sign in, sign out and
 *    recover access using the selected authentication method."
 *
 * Runs without a stored session — that is what the `anonymous` project is for.
 */

function freshEmail(): string {
  return `e2e-auth-${randomUUID().slice(0, 12)}@example.test`;
}

const PASSWORD = 'playwright-placement-2026';

test.describe('getting in and out (§12.1)', () => {
  test('a new student can create an account, sign out and sign back in', async ({ page }) => {
    const email = freshEmail();

    // --- create ------------------------------------------------------------
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('New Student');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();

    // UI 44: a new student sees onboarding, not an empty dashboard.
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
    await page.goto('/dashboard');
    await page.waitForURL('**/dashboard');

    // --- sign out ----------------------------------------------------------
    await page.getByRole('button', { name: /New Student/ }).click();
    await page.getByRole('menuitem', { name: 'Sign out' }).click();
    await page.waitForURL('**/sign-in**');

    // The session is actually gone, not just navigated away from.
    await page.goto('/dashboard');
    await page.waitForURL('**/sign-in**');

    // --- sign back in ------------------------------------------------------
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('a wrong password is refused, without saying which half was wrong', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill('nobody-at-all@example.test');
    await page.getByLabel('Password').fill('definitely-not-the-password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    // Scoped to the form: Next's own route announcer is also role="alert".
    const error = page.locator('form').getByRole('alert');
    await expect(error).toBeVisible();

    // Naming the email would turn the form into a way to find out who has an
    // account here.
    await expect(error).toHaveText(/do not match/i);
    await expect(error).not.toHaveText(/no account|not found|unknown user/i);
  });

  test('recovery asks for an email and says the same thing either way', async ({ page }) => {
    await page.goto('/sign-in');
    await page.getByRole('link', { name: 'Forgot your password?' }).click();
    await page.waitForURL('**/forgot-password');

    await page.getByLabel('Email').fill('nobody-at-all@example.test');
    await page.getByRole('button', { name: 'Send reset link' }).click();

    // Identical confirmation whether or not the address exists.
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  });

  test('a reset link with no token explains itself instead of erroring', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(page.getByRole('heading', { name: /link is incomplete/i })).toBeVisible();
  });
});

test.describe('protected routes', () => {
  test.beforeEach(async ({ context }) => {
    await context.clearCookies();
  });

  for (const path of ['/dashboard', '/applications', '/settings', '/tasks']) {
    test(`sends a signed-out visitor from ${path} to sign in`, async ({ page }) => {
      await page.goto(path);
      await page.waitForURL('**/sign-in**');

      // And remembers where they were going.
      expect(page.url()).toContain(encodeURIComponent(path));
    });
  }

  test('bounces a signed-in student away from the sign-in screen', async ({ page }) => {
    const email = freshEmail();

    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Already In');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');

    await page.goto('/sign-in');
    await page.waitForURL('**/dashboard');
  });
});
