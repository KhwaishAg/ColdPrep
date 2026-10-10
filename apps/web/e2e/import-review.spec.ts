import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const SHEET = [
  'Company,Role,Status,Type,Applied on',
  'Orbit Labs,Platform Intern,Applied,Internship,2026-09-12',
  'Quill Works,Data Analyst,Online assessment cleared,Full time,',
  ',No company here,Applied,,',
].join('\n');

/**
 * Importing a spreadsheet and the weekly review, through the UI. Own account per test: the
 * viewport projects run in parallel.
 */
test.describe('import and weekly review', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Import Student');
    await page.getByLabel('Email').fill(`e2e-import-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  test('a sheet is previewed row by row, imported, and a second import adds nothing', async ({
    page,
  }) => {
    await page.goto('/applications');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from a spreadsheet' });

    await dialog.getByLabel('A CSV file').setInputFiles({
      name: 'applications.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SHEET),
    });
    await expect(dialog).toContainText('2 to add, 0 already here, 1 that cannot be read');
    await expect(dialog.getByRole('row', { name: /Orbit Labs/ })).toContainText('Will be added');
    await expect(dialog.getByRole('row', { name: /No company here/ })).toContainText(
      'No company on this row.',
    );

    await dialog.getByRole('button', { name: 'Import 2 applications' }).click();
    await expect(dialog).toContainText('2 added');
    await dialog.getByRole('button', { name: 'Done' }).click();

    await expect(page.getByRole('row', { name: /Orbit Labs/ })).toBeVisible();
    await expect(page.getByRole('row', { name: /Quill Works/ })).toBeVisible();

    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const again = page.getByRole('dialog', { name: 'Import from a spreadsheet' });
    await again.getByLabel('A CSV file').setInputFiles({
      name: 'applications.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SHEET),
    });
    await expect(again).toContainText('0 to add, 2 already here');
    await expect(again.getByRole('button', { name: 'Import', exact: true })).toBeVisible();
  });

  test('a file with no company column is refused, naming what to call it', async ({ page }) => {
    await page.goto('/applications');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from a spreadsheet' });
    await dialog.getByLabel('A CSV file').setInputFiles({
      name: 'bad.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Name,Thing\nx,y\n'),
    });
    await expect(dialog.getByRole('alert').first()).toContainText('"Company"');
  });

  test('the weekly review counts what was imported and says what to do next', async ({ page }) => {
    await page.goto('/applications');
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Import from a spreadsheet' });
    await dialog.getByLabel('A CSV file').setInputFiles({
      name: 'applications.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(SHEET),
    });
    await dialog.getByRole('button', { name: 'Import 2 applications' }).click();
    await expect(dialog).toContainText('2 added');

    await page.goto('/analytics/review');
    await expect(page.getByRole('heading', { level: 1, name: 'Weekly review' })).toBeVisible();
    const week = page.getByRole('region', { name: 'The week in numbers' });
    await expect(week).toContainText('Applications added');
    await expect(week).toContainText('2');
    await expect(
      page.getByText('You added 2 applications but sent no outreach email.'),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Next week' })).toContainText(
      'Send one outreach email',
    );
  });

  test('is reachable from analytics', async ({ page }) => {
    await page.goto('/analytics');
    await page.getByRole('link', { name: 'Weekly review' }).click();
    await expect(page).toHaveURL(/\/analytics\/review$/);
  });
});
