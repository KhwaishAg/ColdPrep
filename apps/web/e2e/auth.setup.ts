import { test as setup, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { STORAGE_STATE } from './storage-state';
import { completeOnboarding } from './helpers';

/**
 * Creates an account once per run and saves the session for the other specs.
 *
 * It signs up through the real UI rather than seeding a cookie: that way the
 * sign-up form, the cross-origin session cookie and the redirect into the app
 * are all covered by the thing every other test depends on, so a break there
 * fails loudly and first.
 */

setup('create an account and keep the session', async ({ page }) => {
  // Unique per run: the email column is unique, and a suite that only passes
  // on a fresh database is not much of a suite.
  const email = `e2e-${randomUUID().slice(0, 12)}@example.test`;

  await page.goto('/sign-up');

  await page.getByLabel('Your name').fill('E2E Student');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('playwright-placement-2026');
  await page.getByRole('button', { name: 'Create account' }).click();

  // Signing up lands in the app, which is also the proof the session cookie
  // survived the hop between the two origins.
  await page.waitForURL('**/onboarding', { timeout: 30_000 });
  await completeOnboarding(page);
  await page.goto('/dashboard');
  await page.waitForURL('**/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  await page.context().storageState({ path: STORAGE_STATE });
});
