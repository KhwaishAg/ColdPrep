import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 5.3 through the UI (FR-064, FR-065, UI 10, UI 29): a new plan reflects the weaknesses
 * recorded earlier and says which one each topic is for, topics a plan lacks can be accepted one
 * by one, suggested tasks for today can be taken or declined, and Placement Readiness and the
 * observations use what was recorded.
 */
test.describe('adaptive plans and suggestions', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  let applicationId = '';

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Adaptive Student');
    await page.getByLabel('Email').fill(`e2e-ada-${randomUUID().slice(0, 12)}@example.test`);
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
    const app = await page.request.post(`${API}/applications`, { data: { opportunityId: oppId } });
    applicationId = ((await app.json()) as { id: string }).id;
  });

  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  async function recordRounds(page: Page, count = 2, extra: Record<string, unknown> = {}) {
    for (let i = 0; i < count; i += 1) {
      const res = await page.request.post(`${API}/memory/rounds`, {
        data: {
          applicationId,
          type: 'TECHNICAL_INTERVIEW',
          occurredAt: daysAgo(count - i),
          weaknesses: [{ label: 'Graph traversal', severity: 'CRITICAL' }],
          ...extra,
        },
      });
      expect(res.ok()).toBe(true);
    }
  }

  async function startPlan(page: Page, options: { shape?: boolean; round?: string } = {}) {
    await page.goto(`/applications/${applicationId}`);
    await page.getByRole('tab', { name: 'preparation' }).click();
    await page
      .getByRole('button', { name: /Start a plan|New plan/ })
      .first()
      .click();
    await page
      .getByLabel('What are you preparing for?')
      .selectOption({ label: options.round ?? 'Technical interview' });
    const shape = page.getByLabel(/Shape it by what I struggled with/);
    await expect(shape).toBeChecked();
    if (options.shape === false) await shape.uncheck();
    await page.getByRole('button', { name: 'Start plan' }).click();
    await page.waitForURL('**/preparation/*');
  }

  test('a new plan reflects what was recorded, and says which weakness each topic is for', async ({
    page,
  }) => {
    await recordRounds(page);
    await startPlan(page);

    await expect(page.getByText('Shaped by what you recorded')).toBeVisible();
    // Critical and seen twice: 285 minutes instead of 150.
    await expect(page.getByText('0m of 4h 45m')).toBeVisible();
    const graphs = page.getByRole('progressbar', { name: 'Graphs' });
    await expect(graphs).toBeVisible();
    await expect(page.getByText('“Graph traversal” came up in 2 rounds')).toHaveCount(1);
    // Everything else is as the round usually is.
    await expect(page.getByText('0m of 2h 30m').first()).toBeVisible();
  });

  test('a plan can be started without being shaped', async ({ page }) => {
    await recordRounds(page);
    await startPlan(page, { shape: false });
    await expect(page.getByText('Shaped by what you recorded')).toHaveCount(0);
    await expect(page.getByText('“Graph traversal” came up in 2 rounds')).toHaveCount(0);
    await expect(page.getByText('0m of 4h 45m')).toHaveCount(0);
  });

  test('nothing is shaped when nothing has been recorded', async ({ page }) => {
    await startPlan(page);
    await expect(page.getByText('Shaped by what you recorded')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'From your weaknesses' })).toHaveCount(0);
  });

  test('topics a plan lacks are offered one by one, and only added when taken', async ({
    page,
  }) => {
    await recordRounds(page);
    await startPlan(page, { round: 'HR interview', shape: false });

    const offered = page.getByRole('region', { name: 'From your weaknesses' });
    await expect(offered.getByText('Graphs')).toBeVisible();
    await expect(offered.getByText(/“Graph traversal” came up in 2 rounds/)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Graphs' })).toHaveCount(0);

    await offered.getByRole('button', { name: 'Add Graphs to this plan' }).click();
    await expect(page.getByRole('progressbar', { name: 'Graphs' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'From your weaknesses' })).toHaveCount(0);
    await expect(page.getByText('“Graph traversal” came up in 2 rounds')).toBeVisible();

    // A suggested topic can be removed like any other.
    await page.getByRole('button', { name: 'Adjust Graphs' }).click();
    await page.getByRole('button', { name: 'Remove from this plan' }).click();
    await expect(page.getByRole('progressbar', { name: 'Graphs' })).toHaveCount(0);
  });

  /** Opens the readiness note, retrying until the page has hydrated enough to answer a tap. */
  async function openReadinessInfo(page: Page) {
    const info = page.getByText(/What it counts right now/);
    await expect(async () => {
      if (!(await info.isVisible())) {
        await page.getByRole('button', { name: 'How Placement Readiness is calculated' }).click();
      }
      await expect(info).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
  }

  async function addInterview(page: Page, daysAhead = 2) {
    const res = await page.request.post(`${API}/calendar/events`, {
      data: {
        title: 'Technical interview',
        category: 'INTERVIEW',
        startsAt: new Date(Date.now() + daysAhead * 86_400_000).toISOString(),
        applicationId,
      },
    });
    expect(res.ok()).toBe(true);
  }

  test('Today suggests what to do, from the interview and the weakness, each with its reason', async ({
    page,
  }) => {
    await recordRounds(page);
    await addInterview(page);
    await page.goto('/today');
    const block = page.getByRole('region', { name: 'Suggested for today' });
    await expect(block.getByText('Study DSA for Initech')).toBeVisible();
    await expect(block.getByText(/Initech technical interview is .*still to do/)).toBeVisible();
    await expect(block.getByText('Practise: Graph traversal')).toBeVisible();
    await expect(block.getByText(/You noted this in 2 rounds/)).toBeVisible();
  });

  test('a model rewords why it is suggested, once its sentence checks out, and says so', async ({
    page,
  }) => {
    await recordRounds(page);
    await page.goto('/today');
    const block = page.getByRole('region', { name: 'Suggested for today' });
    // The rules' sentence is there at once; nothing waits on the model.
    await expect(block.getByText(/You noted this in 2 rounds/)).toBeVisible();
    // Then the model's, checked against the same facts, with its mark.
    await expect(block.getByText('It came up in 2 rounds', { exact: false })).toBeVisible({
      timeout: 45_000,
    });
    await expect(block.getByText('Reworded by AI')).toBeVisible();
    await expect(block.getByText(/You noted this in 2 rounds/)).toHaveCount(0);
  });

  test('a suggestion can be taken, and becomes a task marked as suggested', async ({ page }) => {
    await recordRounds(page);
    await page.goto('/today');
    const block = page.getByRole('region', { name: 'Suggested for today' });
    await block.getByRole('button', { name: 'Add to today: Practise: Graph traversal' }).click();
    await expect(page.getByText('Added to today')).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Suggested for today' })
        .getByText('Practise: Graph traversal'),
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Practise: Graph traversal' })).toBeVisible();
    await expect(page.getByText('Suggested', { exact: true }).first()).toBeVisible();
  });

  test('a suggestion can be declined, and stays declined', async ({ page }) => {
    await recordRounds(page);
    await page.goto('/today');
    await page
      .getByRole('region', { name: 'Suggested for today' })
      .getByRole('button', { name: 'Not now: Practise: Graph traversal' })
      .click();
    // Nothing else is suggested, so the whole block goes.
    await expect(page.getByRole('region', { name: 'Suggested for today' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Suggested for today' })).toHaveCount(0);
  });

  test('the dashboard shows the same suggestions, and nothing when there are none', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('region', { name: 'Suggested for today' })).toHaveCount(0);
    await recordRounds(page);
    await page.goto('/dashboard');
    await expect(
      page
        .getByRole('region', { name: 'Suggested for today' })
        .getByText('Practise: Graph traversal'),
    ).toBeVisible();
  });

  test('Placement Readiness counts preparation and says how much each part is worth', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await openReadinessInfo(page);
    await expect(
      page.getByText(/Not counted yet: preparation progress, historical performance/),
    ).toBeVisible();
    await expect(page.getByText(/Applications in play \(50%\)/)).toBeVisible();

    await startPlan(page, { shape: false });
    await page.getByRole('button', { name: 'Log time on Arrays & strings' }).click();
    await page.getByLabel('Minutes').fill('75');
    await page.getByRole('button', { name: 'Log time', exact: true }).click();
    await expect(page.getByText('75 minutes logged')).toBeVisible();

    await page.goto('/dashboard');
    await openReadinessInfo(page);
    await expect(
      page.getByText(/Preparation progress \(\d+%\): \d+% of the study time/),
    ).toBeVisible();
    await expect(page.getByText(/Not counted yet: historical performance/)).toBeVisible();
  });

  test('the observations say what keeps coming back, from the records', async ({ page }) => {
    await recordRounds(page, 2);
    await page.goto('/analytics');
    const insights = page.getByRole('region', { name: 'What your data is telling you' });
    await expect(
      insights.getByText('“Graph traversal” has come up in 2 of your 2 recorded rounds.'),
    ).toBeVisible();
    await expect(
      insights.getByText(/you have logged 0 minutes on Graphs in the last 30 days/),
    ).toBeVisible();
  });
});
