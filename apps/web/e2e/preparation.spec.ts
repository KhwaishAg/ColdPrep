import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 5.1 through the UI (FR-060, FR-061, SRS 12.5): a plan can be made for an application,
 * shows topic progress that moves when study time is logged, has a checklist, shows on the
 * application's Preparation tab, and the hub adds it up and says what to prepare first for an
 * interview that is coming.
 */
test.describe('preparation plans and the hub', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  let applicationId = '';

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Prep Student');
    await page.getByLabel('Email').fill(`e2e-prep-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);

    const company = await page.request.post(`${API}/companies`, {
      data: { name: 'Initech', domain: `initech-${randomUUID().slice(0, 6)}.example` },
    });
    const companyId = ((await company.json()) as { id: string }).id;
    const opp = await page.request.post(`${API}/opportunities`, {
      data: { companyId, title: 'Backend intern', type: 'INTERNSHIP' },
    });
    const oppId = ((await opp.json()) as { id: string }).id;
    const app = await page.request.post(`${API}/applications`, {
      data: { opportunityId: oppId },
    });
    applicationId = ((await app.json()) as { id: string }).id;
  });

  async function startPlanFromApplication(page: Page) {
    await page.goto(`/applications/${applicationId}`);
    await page.getByRole('tab', { name: 'preparation' }).click();
    await expect(page.getByText('No preparation plan yet.')).toBeVisible();
    await page.getByRole('button', { name: 'Start a plan' }).click();
    await page
      .getByLabel('What are you preparing for?')
      .selectOption({ label: 'Technical interview' });
    await page.getByRole('button', { name: 'Start plan' }).click();
    await page.waitForURL('**/preparation/*');
  }

  test('an empty hub says what a plan is and offers to start one', async ({ page }) => {
    await page.goto('/preparation');
    await expect(page.getByRole('heading', { level: 1, name: 'Preparation' })).toBeVisible();
    await expect(page.getByText('No topics being prepared yet.')).toBeVisible();
    await expect(page.getByText(/No interview or assessment in the next 30 days/)).toBeVisible();
  });

  test('a plan for an application starts at nothing and moves when time is logged', async ({
    page,
  }) => {
    await startPlanFromApplication(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Initech — technical interview preparation' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Backend intern' })).toBeVisible();

    const dsa = page.getByRole('progressbar', { name: 'Arrays & strings' });
    await expect(dsa).toHaveAttribute('aria-valuenow', '0');

    await page.getByRole('button', { name: 'Log time on Arrays & strings' }).click();
    await page.getByLabel('Minutes').fill('75');
    await page.getByRole('button', { name: 'Log time', exact: true }).click();
    await expect(page.getByText('75 minutes logged on Arrays & strings')).toBeVisible();
    await expect(dsa).toHaveAttribute('aria-valuenow', '50');
    await expect(page.getByText('1h 15m of 2h 30m')).toBeVisible();
    await expect(page.getByText('Recent study')).toBeVisible();
  });

  test('a topic’s target and confidence can be changed, and a topic can be added', async ({
    page,
  }) => {
    await startPlanFromApplication(page);
    await page.getByRole('button', { name: 'Log time on Arrays & strings' }).click();
    await page.getByLabel('Minutes').fill('30');
    await page.getByRole('button', { name: 'Log time', exact: true }).click();
    const dsa = page.getByRole('progressbar', { name: 'Arrays & strings' });
    await expect(dsa).toHaveAttribute('aria-valuenow', '20');

    await page.getByRole('button', { name: 'Adjust Arrays & strings' }).click();
    await page.getByLabel('Target minutes').fill('60');
    await page.getByLabel('How confident are you?').selectOption({ label: 'Shaky' });
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(dsa).toHaveAttribute('aria-valuenow', '50');
    await expect(page.getByText('Feeling: shaky')).toBeVisible();

    await page.getByLabel('Add a topic').selectOption({ label: 'Scaling, caching & queues' });
    await page.getByRole('button', { name: 'Add topic' }).click();
    await expect(
      page.getByRole('progressbar', { name: 'Scaling, caching & queues' }),
    ).toBeVisible();
  });

  test('the checklist can be ticked, added to and removed', async ({ page }) => {
    await startPlanFromApplication(page);
    const first = page.getByRole('checkbox', { name: /Read what Initech does/ });
    await expect(first).toHaveAttribute('aria-checked', 'false');
    await first.click();
    await expect(first).toHaveAttribute('aria-checked', 'true');

    await page.getByLabel('Add to the checklist').fill('Charge the laptop');
    await page.getByRole('button', { name: 'Add to checklist' }).click();
    const added = page.getByRole('checkbox', { name: /Charge the laptop/ });
    await expect(added).toBeVisible();
    await page.getByRole('button', { name: 'Remove “Charge the laptop”' }).click();
    await expect(added).toHaveCount(0);
  });

  test('the plan shows on the application’s Preparation tab, with topic bars', async ({ page }) => {
    await startPlanFromApplication(page);
    await page.goto(`/applications/${applicationId}`);
    await page.getByRole('tab', { name: 'preparation' }).click();
    await expect(
      page.getByRole('link', { name: 'Initech — technical interview preparation' }),
    ).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'DSA' })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'SQL' })).toBeVisible();
  });

  test('the hub adds up the plans and lists them', async ({ page }) => {
    await startPlanFromApplication(page);
    await page.getByRole('button', { name: 'Log time on Arrays & strings' }).click();
    await page.getByLabel('Minutes').fill('150');
    await page.getByRole('button', { name: 'Log time', exact: true }).click();
    await expect(page.getByText('150 minutes logged')).toBeVisible();

    await page.goto('/preparation');
    await expect(page.getByText('Overall preparation')).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'DSA' })).toBeVisible();
    await expect(
      page.getByRole('link', { name: /Initech — technical interview preparation/ }),
    ).toBeVisible();
  });

  test('an interview on the calendar shows on the hub with what to prepare first', async ({
    page,
  }) => {
    const when = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const event = await page.request.post(`${API}/calendar/events`, {
      data: {
        title: 'Technical interview',
        category: 'INTERVIEW',
        startsAt: when,
        applicationId,
      },
    });
    expect(event.ok()).toBe(true);

    await page.goto('/preparation');
    await expect(page.getByText('Upcoming interviews')).toBeVisible();
    await expect(page.getByText('Initech', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('3 days', { exact: true })).toBeVisible();
    await expect(page.getByText('no plan yet')).toBeVisible();

    await page.getByRole('button', { name: /Start preparation for Initech/ }).click();
    await page.waitForURL('**/preparation/*');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Initech');

    await page.goto('/preparation');
    await expect(page.getByRole('button', { name: /Open preparation for Initech/ })).toBeVisible();
  });

  test('a plan can be paused and deleted, and the page says so', async ({ page }) => {
    await startPlanFromApplication(page);
    await page.getByRole('button', { name: 'Plan settings' }).click();
    await page.getByLabel('Status').selectOption({ label: 'Paused' });
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Plan saved')).toBeVisible();
    await expect(page.getByText('Paused').first()).toBeVisible();

    await page.getByRole('button', { name: 'Plan settings' }).click();
    await page.getByRole('button', { name: 'Delete plan' }).click();
    await page.getByRole('button', { name: 'Yes, delete this plan' }).click();
    await page.waitForURL('**/preparation');
    await expect(page.getByText('No topics being prepared yet.')).toBeVisible();
  });

  test('the dashboard shows preparation progress, and points at the hub when there is none', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    const section = page.getByRole('region', { name: 'Preparation', exact: true });
    await expect(section.getByText('No preparation plan yet.')).toBeVisible();

    await startPlanFromApplication(page);
    await page.getByRole('button', { name: 'Log time on Arrays & strings' }).click();
    await page.getByLabel('Minutes').fill('45');
    await page.getByRole('button', { name: 'Log time', exact: true }).click();
    await expect(page.getByText('45 minutes logged')).toBeVisible();

    await page.goto('/dashboard');
    await expect(section.getByRole('progressbar')).toHaveCount(5);
    await expect(section.getByText(/studied in the last 7 days/)).toBeVisible();
    await section.getByRole('link', { name: 'Open Preparation' }).click();
    await page.waitForURL('**/preparation');
  });

  test('a plan that is not there says so', async ({ page }) => {
    await page.goto('/preparation/does-not-exist');
    await expect(page.getByText('That plan is not here.')).toBeVisible();
  });
});
