import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 5.2 through the UI (FR-062, FR-063, SRS 12.5): a round can be recorded with its questions,
 * what went wrong and what was learned, it appears on the application and in its history, the same
 * weakness coming back is counted as a repeat, and a round that has passed is asked about once.
 */
test.describe('placement memory', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  let applicationId = '';

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Memory Student');
    await page.getByLabel('Email').fill(`e2e-mem-${randomUUID().slice(0, 12)}@example.test`);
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

  async function recordRound(page: Page, over: { struggled?: string; asked?: string } = {}) {
    await page.getByRole('button', { name: 'Record a round' }).first().click();
    await page.getByLabel('Which application?').selectOption({ label: 'Initech · Backend intern' });
    await page.getByLabel('What was it?').selectOption({ label: 'Technical interview' });
    await page.getByLabel('How did it feel?').selectOption({ label: 'Fairly confident' });
    await page
      .getByLabel('What were you asked?')
      .fill(over.asked ?? 'Explain your project architecture\nWhy Isolation Forest?');
    await page
      .getByLabel('What did you struggle with?')
      .fill(over.struggled ?? 'System design explanation');
    await page.getByLabel('What did it teach you?').fill('Go high-level first.');
    await page.getByRole('button', { name: 'Record round', exact: true }).click();
    await expect(page.getByText('Round recorded')).toBeVisible();
  }

  test('an empty page says what it is for and offers to record a round', async ({ page }) => {
    await page.goto('/memory');
    await expect(page.getByRole('heading', { level: 1, name: 'Placement Memory' })).toBeVisible();
    await expect(page.getByText('No rounds recorded yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Question' })).toBeDisabled();
    await expect(page.getByText(/Nothing noted yet/)).toBeVisible();
  });

  test('a round is recorded with what was asked, struggled with and learned', async ({ page }) => {
    await page.goto('/memory');
    await recordRound(page);
    const card = page.getByRole('article', { name: /Initech technical interview/ });
    await expect(card.getByText('Explain your project architecture')).toBeVisible();
    await expect(card.getByText('Why Isolation Forest?')).toBeVisible();
    await expect(card.getByText('System design explanation')).toBeVisible();
    await expect(card.getByText('Go high-level first.')).toBeVisible();
    await expect(card.getByText('Fairly confident')).toBeVisible();
    await expect(card.getByText('Waiting to hear')).toBeVisible();
  });

  test('it shows on the application, and in its history', async ({ page }) => {
    await page.goto('/memory');
    await recordRound(page);
    await page.goto(`/applications/${applicationId}`);
    const section = page.getByRole('region', { name: 'Placement Memory' });
    await expect(section.getByText('Technical interview')).toBeVisible();
    await expect(section.getByText(/2 questions/)).toBeVisible();
    await page.getByRole('tab', { name: 'timeline' }).click();
    await expect(
      page.getByText('Recorded initech technical interview: 2 questions, 1 lesson'),
    ).toBeVisible();
  });

  test('a round can be recorded from the application', async ({ page }) => {
    await page.goto(`/applications/${applicationId}`);
    const section = page.getByRole('region', { name: 'Placement Memory' });
    await expect(section.getByText('No rounds recorded for this application.')).toBeVisible();
    await section.getByRole('button', { name: 'Record a round' }).first().click();
    await expect(page.getByLabel('Which application?')).toHaveCount(0);
    await page.getByLabel('What were you asked?').fill('Reverse a linked list');
    await page.getByRole('button', { name: 'Record round', exact: true }).click();
    await expect(section.getByText(/1 question/)).toBeVisible();
  });

  test('questions, lessons and weaknesses can be added, edited and removed on a card', async ({
    page,
  }) => {
    await page.goto('/memory');
    await recordRound(page, { asked: 'First question', struggled: 'Pacing' });
    const card = page.getByRole('article', { name: /Initech technical interview/ });

    await card.getByRole('button', { name: 'Add question' }).click();
    await page
      .getByRole('textbox', { name: 'The question' })
      .fill('Difference between GRU and LSTM');
    await page.getByLabel('Did you get it?').selectOption({ label: 'Yes, I answered it' });
    await page.getByRole('button', { name: 'Add question', exact: true }).click();
    await expect(card.getByText('Difference between GRU and LSTM')).toBeVisible();
    await expect(card.getByText('I answered it')).toBeVisible();

    await card.getByRole('button', { name: /Edit “Difference between GRU/ }).click();
    await page.getByRole('textbox', { name: 'The question' }).fill('GRU versus LSTM');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card.getByText('GRU versus LSTM')).toBeVisible();

    await card.getByRole('button', { name: 'Add lesson' }).click();
    await page.getByLabel('The lesson').fill('Ask for a hint after five minutes.');
    await page.getByRole('button', { name: 'Add lesson', exact: true }).click();
    await expect(card.getByText('Ask for a hint after five minutes.')).toBeVisible();

    await card.getByRole('button', { name: 'Add weakness' }).click();
    await page.getByLabel('What did you struggle with?').fill('Graph traversal');
    await page.getByLabel('How serious is it?').selectOption({ label: 'Critical' });
    await page.getByRole('button', { name: 'Add weakness', exact: true }).click();
    await expect(card.getByText('Graph traversal')).toBeVisible();

    await card.getByRole('button', { name: /Remove “GRU versus LSTM”/ }).click();
    await expect(card.getByText('GRU versus LSTM')).toHaveCount(0);
    await card.getByRole('button', { name: /Take “Graph traversal” off this round/ }).click();
    await expect(card.getByText('Graph traversal')).toHaveCount(0);
  });

  test('the same weakness in two rounds is counted as a repeat', async ({ page }) => {
    await page.goto('/memory');
    await recordRound(page, { struggled: 'System design explanation' });
    await recordRound(page, { struggled: 'explanation of the system design' });
    const list = page.getByRole('region', { name: 'Weaknesses' });
    await expect(list.getByText('Repeated: came up in 2 rounds')).toBeVisible();
    await expect(list.getByText('System design explanation', { exact: true })).toHaveCount(1);
    await expect(page.getByText('Weaknesses that came up more than once')).toBeVisible();
  });

  test('a weakness can be marked resolved, reopened and deleted', async ({ page }) => {
    await page.goto('/memory');
    await page.getByRole('button', { name: 'Add Weakness' }).click();
    await page.getByLabel('What did you struggle with?').fill('Nervous at the start');
    await page.getByRole('button', { name: 'Add weakness', exact: true }).click();
    const list = page.getByRole('region', { name: 'Weaknesses' });
    await expect(list.getByText('Nervous at the start', { exact: true })).toBeVisible();
    await expect(list.getByText(/Came up once/)).toBeVisible();

    await list.getByRole('button', { name: 'Mark resolved' }).click();
    await expect(list.getByText('Resolved', { exact: true })).toBeVisible();
    await list.getByRole('button', { name: 'Reopen' }).click();
    await expect(list.getByText('Resolved', { exact: true })).toHaveCount(0);

    await list.getByRole('button', { name: /Delete “Nervous at the start”/ }).click();
    await list.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(list.getByText('Nervous at the start', { exact: true })).toHaveCount(0);
  });

  test('a round can be edited and deleted, after saying what deleting does', async ({ page }) => {
    await page.goto('/memory');
    await recordRound(page);
    const card = page.getByRole('article', { name: /Initech technical interview/ });
    await card.getByRole('button', { name: /^Edit Initech/ }).click();
    await page.getByLabel('How did it go?').selectOption({ label: 'Cleared' });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card.getByText('Cleared')).toBeVisible();

    await card.getByRole('button', { name: /^Delete Initech/ }).click();
    await expect(card.getByText(/Weaknesses stay/)).toBeVisible();
    await card.getByRole('button', { name: 'Yes, delete it' }).click();
    await expect(page.getByText('No rounds recorded yet.')).toBeVisible();
    // The weakness it taught is still there.
    await expect(
      page
        .getByRole('region', { name: 'Weaknesses' })
        .getByText('System design explanation', { exact: true }),
    ).toBeVisible();
  });

  test('an interview that has passed is asked about, filled in from the event, and asked once', async ({
    page,
  }) => {
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
    for (const [title, hours] of [
      ['HR round with Priya', 5],
      ['Technical interview', 30],
    ] as const) {
      const res = await page.request.post(`${API}/calendar/events`, {
        data: { title, category: 'INTERVIEW', startsAt: ago(hours), applicationId },
      });
      expect(res.ok()).toBe(true);
    }

    await page.goto('/memory');
    const prompt = page.getByRole('region', { name: 'How did it go?' });
    await expect(prompt.getByText('Initech hr interview')).toBeVisible();
    await expect(prompt.getByText('Initech technical interview')).toBeVisible();

    await prompt.getByRole('button', { name: 'Record Initech hr interview' }).click();
    await expect(page.getByLabel('What was it?')).toHaveValue('HR_INTERVIEW');
    await page.getByLabel('What did it teach you?').fill('Have two stories ready.');
    await page.getByRole('button', { name: 'Record round', exact: true }).click();
    await expect(page.getByText('Round recorded')).toBeVisible();
    await expect(prompt.getByText('Initech hr interview')).toHaveCount(0);

    await prompt
      .getByRole('button', { name: 'Initech technical interview did not happen' })
      .click();
    await expect(page.getByRole('region', { name: 'How did it go?' })).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('region', { name: 'How did it go?' })).toHaveCount(0);
  });

  test('the dashboard asks too, and says nothing when there is nothing to record', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await expect(page.getByRole('region', { name: 'How did it go?' })).toHaveCount(0);

    await page.request.post(`${API}/calendar/events`, {
      data: {
        title: 'Online assessment',
        category: 'ONLINE_ASSESSMENT',
        startsAt: new Date(Date.now() - 4 * 3_600_000).toISOString(),
        applicationId,
      },
    });
    await page.goto('/dashboard');
    const prompt = page.getByRole('region', { name: 'How did it go?' });
    await expect(prompt.getByText('Initech online assessment')).toBeVisible();
    await prompt.getByRole('button', { name: 'Record Initech online assessment' }).click();
    await expect(page.getByLabel('What was it?')).toHaveValue('ONLINE_ASSESSMENT');
  });
});
