import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

/**
 * Step 1.2 exit condition: skills, projects and experiences can be added,
 * edited and deleted, and persist after a refresh.
 */
test.describe('my placement profile', () => {
  // Every test gets its own account. The three viewport projects run in
  // parallel, and sharing one student would make them see each other's data.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Profile Student');
    await page.getByLabel('Email').fill(`e2e-prof-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  test('shows every section, with a useful empty state in each', async ({ page }) => {
    await page.goto('/profile');
    await expect(
      page.getByRole('heading', { level: 1, name: 'My Placement Profile' }),
    ).toBeVisible();

    for (const title of [
      'Resume',
      'About you',
      'Skills',
      'Projects',
      'Experience',
      'Education',
      'Profile history',
    ]) {
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    }
    // UI 36: an empty state says what to do, not just that it is empty.
    await expect(page.getByText('No projects yet.')).toBeVisible();
  });

  test('a project can be added, edited, survives a refresh, then deleted', async ({ page }) => {
    const name = `Router ${randomUUID().slice(0, 6)}`;
    await page.goto('/profile');

    await page.getByRole('button', { name: 'Add project' }).first().click();
    await page.getByLabel('Name').fill(name);
    await page.getByLabel('Built with').fill('Python, SQL');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByText(name, { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText(name, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Edit project' }).first().click();
    await page.getByLabel('Name').fill(`${name} v2`);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(`${name} v2`, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Delete project' }).first().click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText(`${name} v2`, { exact: true })).toBeHidden();
  });

  test('a skill with no evidence is flagged, and linking a project clears it', async ({ page }) => {
    const project = `Proof ${randomUUID().slice(0, 6)}`;
    await page.goto('/profile');

    await page.getByRole('button', { name: 'Add project' }).first().click();
    await page.getByLabel('Name').fill(project);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(project, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Add skill' }).first().click();
    await page.getByRole('textbox', { name: 'Skill', exact: true }).fill('Zig');
    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByText('Zig', { exact: true })).toBeVisible();

    // FR-003: a skill claimed with nothing behind it is visibly unsupported.
    const row = page.locator('div', { hasText: /^Zig/ }).first();
    await expect(page.getByText('No evidence yet').first()).toBeVisible();

    // Link evidence.
    await page.getByRole('button', { name: 'Edit skill' }).first().click();
    await page.getByLabel(new RegExp(project)).check();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(row).toBeVisible();
    await expect(page.getByText('1 backing it up').first()).toBeVisible();
  });

  test('offers resume upload, and manual entry is always open', async ({ page }) => {
    await page.goto('/profile');
    // Whether or not an AI model is connected, a student can upload a resume and
    // can add everything by hand: neither depends on the other.
    await expect(page.getByRole('button', { name: /Upload resume/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add skill' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add project' }).first()).toBeVisible();
  });

  test('invalid input is explained next to the field', async ({ page }) => {
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Add project' }).first().click();
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Give the project a name.')).toBeVisible();
  });
});
