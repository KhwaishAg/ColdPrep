import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

/**
 * Step 1.3 exit conditions, through the UI:
 *   - an opportunity can be taken by hand from DISCOVERED to OFFER, every step
 *     on the timeline
 *   - correcting a stage adds an event and removes none
 */
test.describe('applications', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('CRM Student');
    await page.getByLabel('Email').fill(`e2e-crm-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  async function addApplication(page: Page, company: string, role: string) {
    await page.goto('/applications');
    // UI 36: the empty state tells you what to do.
    await page.getByRole('button', { name: 'Add your first application' }).click();
    await page.getByLabel('Company').fill(company);
    await page.getByLabel('Role').fill(role);
    await page.getByRole('button', { name: 'Add application' }).last().click();
    await expect(page.getByRole('link', { name: company })).toBeVisible();
  }

  test('an empty list explains itself, then shows the application once added', async ({ page }) => {
    await page.goto('/applications');
    await expect(page.getByText('No applications yet.')).toBeVisible();
    await addApplication(page, 'Acme Robotics', 'Backend intern');
    await expect(page.getByText('Backend intern')).toBeVisible();
  });

  test('takes an application from DISCOVERED to OFFER with every step on the timeline', async ({
    page,
  }) => {
    await addApplication(page, 'Initech', 'SDE intern');
    await page.getByRole('link', { name: 'Initech' }).click();

    for (const stage of ['Saved', 'Applied', 'OA / PPT', 'Technical interview', 'Offer']) {
      await page.getByLabel('Move to stage').selectOption({ label: stage });
      await page.getByRole('button', { name: 'Move', exact: true }).click();
      await expect(page.getByLabel('Move to stage')).toHaveValue(/.+/);
    }

    await page.getByRole('tab', { name: 'timeline' }).click();
    for (const stage of ['saved', 'applied', 'oa ppt', 'technical interview', 'offer']) {
      await expect(
        page.getByText(new RegExp(`Moved from .* to ${stage.replace('/', '\\/')}`, 'i')),
      ).toBeVisible();
    }
    await expect(page.getByText('Added to your pipeline')).toBeVisible();
  });

  test('a backward move is a correction: it says so, and removes nothing', async ({ page }) => {
    await addApplication(page, 'Hooli', 'ML intern');
    await page.getByRole('link', { name: 'Hooli' }).click();

    await page.getByLabel('Move to stage').selectOption({ label: 'Offer' });
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(page.getByText('Stage updated')).toBeVisible();

    await page.getByLabel('Move to stage').selectOption({ label: 'Applied' });
    // The control explains it *before* anything happens.
    await expect(page.getByText(/recorded as a correction/i)).toBeVisible();
    await page.getByRole('button', { name: 'Record correction' }).click();
    await expect(page.getByText('Correction recorded')).toBeVisible();

    await page.getByRole('tab', { name: 'timeline' }).click();
    await expect(page.getByText('Correction', { exact: true })).toBeVisible();
    // The entry it corrects is still there, marked rather than deleted.
    await expect(page.getByText(/superseded by a correction/i)).toBeVisible();
    await expect(page.getByText(/Moved from .* to offer/i)).toBeVisible();
  });

  test('the off-campus pipeline shows the card in its stage column', async ({ page }) => {
    await addApplication(page, 'Globex', 'Data intern');
    await page.goto('/off-campus');
    const column = page.getByRole('region', { name: /^Discovered, 1$/ });
    await expect(column.getByText('Globex')).toBeVisible();
  });

  test('refuses a duplicate company by domain and offers the existing one', async ({ page }) => {
    await page.goto('/companies');
    for (const name of ['Stripe', 'Stripe Payments']) {
      await page
        .getByRole('button', { name: /Add (a )?company/ })
        .first()
        .click();
      await page.getByLabel('Name').fill(name);
      await page.getByLabel('Website').fill('stripe.com');
      await page.getByRole('button', { name: 'Add company' }).last().click();
    }
    await expect(page.getByText(/already track Stripe/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open it' })).toBeVisible();
  });
});
