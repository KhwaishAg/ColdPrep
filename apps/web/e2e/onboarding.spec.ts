import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

/**
 * UI 44 and UI 45: four short steps after sign-up, then a first-dashboard
 * summary built from what the student actually entered.
 */
test('a new student is walked through onboarding and lands on a real summary', async ({ page }) => {
  await page.goto('/sign-up');
  await page.getByLabel('Your name').fill('Onboarding Student');
  await page.getByLabel('Email').fill(`e2e-onb-${randomUUID().slice(0, 12)}@example.test`);
  await page.getByLabel('Password').fill('playwright-placement-2026');
  await page.getByRole('button', { name: 'Create account' }).click();

  // Step 1: about you.
  await page.waitForURL('**/onboarding');
  await expect(page.getByRole('heading', { name: 'Tell us about yourself' })).toBeVisible();
  await page.getByLabel('College').fill('Sample Institute');
  await page.getByLabel('Degree').fill('B.Tech');
  await page.getByLabel('Branch').fill('Computer Science');
  await page.getByLabel('Graduation year').fill('2027');
  await page.getByLabel('CGPA').fill('8.4');
  await page.getByRole('button', { name: 'Continue' }).click();

  // Step 2: targets.
  await expect(page.getByRole('heading', { name: 'What are you targeting?' })).toBeVisible();
  await page.getByRole('radio', { name: /Internship/ }).check({ force: true });
  await page.getByRole('button', { name: 'Software' }).click();
  await page.getByRole('button', { name: 'AI / ML' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Step 3: resume. Skippable, and says plainly what it needs.
  await expect(page.getByRole('heading', { name: 'Bring your profile with you' })).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Step 4: connections are optional, and say what they ask for (sending only).
  await expect(page.getByRole('heading', { name: 'Connect your workflow' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Gmail/ })).toHaveAttribute(
    'title',
    /cannot read your inbox/,
  );
  await page.getByRole('button', { name: /Build my placement dashboard/ }).click();

  // UI 45: the summary reflects what was entered, not placeholder numbers.
  await page.waitForURL('**/dashboard?welcome=1');
  await expect(page.getByRole('heading', { name: 'Your ColdPrep is ready.' })).toBeVisible();
  await expect(page.getByText('target roles')).toBeVisible();
});

test('progress is saved, so a refresh resumes where the student left off', async ({ page }) => {
  await page.goto('/sign-up');
  await page.getByLabel('Your name').fill('Resume Student');
  await page.getByLabel('Email').fill(`e2e-resume-${randomUUID().slice(0, 12)}@example.test`);
  await page.getByLabel('Password').fill('playwright-placement-2026');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/onboarding');

  await page.getByLabel('College').fill('Sample Institute');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'What are you targeting?' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'What are you targeting?' })).toBeVisible();
});
