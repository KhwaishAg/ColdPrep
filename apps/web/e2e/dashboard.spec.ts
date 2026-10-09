import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

/**
 * Step 1.4 exit conditions through the UI: the dashboard answers its four
 * questions, counts come from real events, and the palette and quick-add reach
 * everything in no more than three steps (NFR-011).
 */
test.describe('dashboard and search', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Dash Student');
    await page.getByLabel('Email').fill(`e2e-dash-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
    await page.goto('/dashboard');
  });

  async function quickAddApplication(page: Page, company: string, stage = 'Applied') {
    await page.getByRole('button', { name: 'Quick add' }).click();
    await page.getByRole('menuitem', { name: 'Application' }).click();
    await page.getByLabel('Company').fill(company);
    await page.getByLabel('Role').fill('Backend intern');
    await page.getByLabel('Where it stands').selectOption({ label: stage });
    await page.getByRole('button', { name: 'Add application' }).last().click();
    await expect(page.getByText('Application added')).toBeVisible();
  }

  test('a new student sees a calm, useful empty dashboard', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      /Good (morning|afternoon|evening)|Hello/,
    );
    await expect(page.getByText('Your placement season at a glance.')).toBeVisible();

    // UI 36: every empty section says what to do rather than just that it is empty.
    await expect(page.getByText('Nothing scheduled.')).toBeVisible();
    await expect(page.getByText('Nothing needs you right now.')).toBeVisible();
    await expect(page.getByText('No applications to chart yet.')).toBeVisible();
  });

  test('Placement Readiness explains itself, and says what it does not count yet', async ({
    page,
  }) => {
    await expect(page.getByRole('heading', { name: 'Placement Readiness' })).toBeVisible();
    const info = page.getByRole('button', { name: 'How Placement Readiness is calculated' });
    // Scrolled into view first: Radix closes a tooltip when the page scrolls, and focusing
    // a control below the fold would scroll it.
    await info.scrollIntoViewIfNeeded();
    const tip = page.getByRole('tooltip');
    // A tap opens it as well as hover and focus (a phone has neither), retried until the page has
    // hydrated enough to answer.
    await expect(async () => {
      if (!(await tip.isVisible())) await info.click();
      await expect(tip).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await expect(tip).toContainText('Calculated from application activity, preparation progress');
    // UI 10: not a fake scientific measurement, so what is missing is stated.
    await expect(tip).toContainText(/not counted yet/i);
  });

  test('counts come from the application events and update as an application moves', async ({
    page,
  }) => {
    await quickAddApplication(page, 'Initech', 'Applied');

    const pulse = page.getByRole('region', { name: 'Placement Pulse' });
    await expect(
      pulse.getByText('Applications').locator('..').getByText('1', { exact: true }),
    ).toBeVisible();

    const appliedRow = page.getByRole('img', { name: 'Applied: 1' });
    await expect(appliedRow).toBeVisible();
    await expect(page.getByRole('img', { name: 'Offer: 0' })).toBeVisible();

    // Move it to OFFER by hand and the funnel follows the events.
    await page.goto('/applications');
    await page.getByRole('link', { name: 'Initech' }).click();
    await page.getByLabel('Move to stage').selectOption({ label: 'Offer' });
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await expect(page.getByText('Stage updated')).toBeVisible();

    await page.goto('/dashboard');
    await expect(page.getByRole('img', { name: 'Offer: 1' })).toBeVisible();
  });

  test('the funnel can be switched by channel', async ({ page }) => {
    await quickAddApplication(page, 'Globex', 'Applied'); // off-campus by default
    await page.getByRole('button', { name: 'On-Campus' }).click();
    await expect(page.getByText('No applications to chart yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Off-Campus' }).click();
    await expect(page.getByRole('img', { name: 'Applied: 1' })).toBeVisible();
  });

  test('an event added through quick add shows under Upcoming with a countdown', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Quick add' }).click();
    await page.getByRole('menuitem', { name: 'Event' }).click();
    await page.getByLabel('What is it').fill('Epsilon online assessment');
    await page.getByRole('button', { name: 'Add event' }).last().click();

    // Scoped to the page: the top bar's next-event indicator shows the same title.
    await expect(
      page.locator('#main').getByText('Epsilon online assessment', { exact: true }),
    ).toBeVisible();
    // UI 11: a day heading and a countdown, and a status that is not colour alone.
    await expect(page.locator('#main').getByText('Tomorrow').first()).toBeVisible();
    await expect(page.locator('#main').getByText('Online assessment').first()).toBeVisible();
  });

  test('the command palette finds an application and opens it from the keyboard', async ({
    page,
  }) => {
    await quickAddApplication(page, 'Hooli Robotics', 'Saved');

    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search' })).toBeVisible();

    await page.getByPlaceholder('Search anything...').fill('hooli');
    await expect(page.getByRole('option', { name: /Hooli Robotics/ }).first()).toBeVisible();

    await page.keyboard.press('Enter');
    await page.waitForURL('**/applications/**');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Backend intern');
  });

  test('the palette can add a task without leaving the page (three steps)', async ({ page }) => {
    await page.keyboard.press('Control+k'); // step 1
    await page.getByRole('option', { name: 'Add task' }).click(); // step 2
    await page.getByRole('textbox', { name: 'Task', exact: true }).fill('Revise SQL joins');
    await page.getByRole('button', { name: 'Add task' }).last().click(); // step 3
    await expect(page.getByText('Task added')).toBeVisible();

    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Search anything...').fill('SQL');
    await expect(page.getByRole('option', { name: /Revise SQL joins/ })).toBeVisible();
  });

  test('says so, rather than showing a blank list, when nothing matches', async ({ page }) => {
    await page.keyboard.press('Control+k');
    await page.getByPlaceholder('Search anything...').fill('zzzqqq-nothing');
    await expect(page.getByText(/Nothing matches that/)).toBeVisible();
  });
});

test.describe('company management', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('a contact can be added, edited and removed from a company', async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Contact Student');
    await page.getByLabel('Email').fill(`e2e-ct-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);

    await page.goto('/companies');
    await page
      .getByRole('button', { name: /Add (a )?company/ })
      .first()
      .click();
    await page.getByLabel('Name').fill('Umbrella Corp');
    await page.getByRole('button', { name: 'Add company' }).last().click();
    await page.getByRole('link', { name: /Umbrella Corp/ }).click();

    await page
      .getByRole('button', { name: /Add (a )?contact/ })
      .first()
      .click();
    await page.getByLabel('Name').fill('Alice Recruiter');
    await page.getByRole('textbox', { name: 'Role', exact: true }).fill('Campus recruiter');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Alice Recruiter')).toBeVisible();

    await page.getByRole('button', { name: 'Edit contact' }).click();
    await page.getByLabel('Name').fill('Alice R. Recruiter');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Alice R. Recruiter')).toBeVisible();

    await page.getByRole('button', { name: 'Delete contact' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText('Alice R. Recruiter')).toBeHidden();

    // And the company itself can be edited, then deleted.
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByLabel('Industry').fill('Pharma');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Pharma')).toBeVisible();

    await page.getByRole('button', { name: 'Delete company' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await page.waitForURL('**/companies');
  });
});
