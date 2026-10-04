import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 2.4 through the UI (SRS §12.6): the page's numbers come from the student's
 * own events, can be filtered by channel, company, role and period, and the
 * observations rest on real figures.
 */
test.describe('placement analytics', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Analytics Student');
    await page.getByLabel('Email').fill(`e2e-an-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  const companies = new WeakMap<Page, Map<string, { id: string }>>();
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

  async function post<T>(page: Page, path: string, data: object): Promise<T> {
    const res = await page.request.post(`${API}${path}`, { data });
    if (!res.ok()) throw new Error(`${path} returned ${res.status()}`);
    return (await res.json()) as T;
  }

  /** An application sent `sent` days ago that went on through the given stages, each a day later. */
  async function application(
    page: Page,
    spec: {
      company: string;
      title: string;
      channel?: 'ON_CAMPUS' | 'OFF_CAMPUS';
      type?: string;
      sent: number;
      then?: string[];
    },
  ) {
    // One company record per name, so two applications to Acme belong to the same company.
    let known = companies.get(page);
    if (!known) companies.set(page, (known = new Map()));
    let company = known.get(spec.company);
    if (!company) {
      const domain = `${spec.company.toLowerCase().replace(/[^a-z0-9]/g, '')}-${randomUUID().slice(0, 5)}.example`;
      company = await post<{ id: string }>(page, '/companies', { name: spec.company, domain });
      known.set(spec.company, company);
    }
    const opp = await post<{ id: string }>(page, '/opportunities', {
      companyId: company.id,
      title: spec.title,
      type: spec.type ?? 'INTERNSHIP',
    });
    const created = await post<{ id: string }>(page, '/applications', {
      opportunityId: opp.id,
      channel: spec.channel ?? 'OFF_CAMPUS',
    });
    await post(page, `/applications/${created.id}/events`, {
      toStage: 'APPLIED',
      occurredAt: daysAgo(spec.sent),
    });
    for (const [i, toStage] of (spec.then ?? []).entries()) {
      await post(page, `/applications/${created.id}/events`, {
        toStage,
        occurredAt: daysAgo(spec.sent - 1 - i),
      });
    }
  }

  async function seed(page: Page) {
    // Six sent in the last 30 days: 3 replied, 1 reached an interview, 1 offer.
    await application(page, {
      company: 'Acme',
      title: 'Backend intern',
      sent: 20,
      then: ['ACKNOWLEDGED', 'TECHNICAL_INTERVIEW', 'OFFER'],
    });
    await application(page, {
      company: 'Acme',
      title: 'Data intern',
      sent: 18,
      then: ['ACKNOWLEDGED'],
    });
    await application(page, { company: 'Globex', title: 'Backend intern', sent: 16 });
    await application(page, { company: 'Initech', title: 'SDE', type: 'FULL_TIME', sent: 14 });
    await application(page, {
      company: 'Epsilon',
      title: 'Associate engineer',
      type: 'FULL_TIME',
      channel: 'ON_CAMPUS',
      sent: 12,
      then: ['OA_PPT'],
    });
    await application(page, {
      company: 'ZS',
      title: 'Analyst',
      type: 'FULL_TIME',
      channel: 'ON_CAMPUS',
      sent: 10,
    });
    // One sent long ago, outside the default window.
    await application(page, { company: 'Oldco', title: 'Backend intern', sent: 70 });
  }

  const headline = (page: Page) => page.getByRole('region', { name: 'Headline numbers' });

  test('a new student sees calm zeros and what the page is waiting for', async ({ page }) => {
    await page.goto('/analytics');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Placement Analytics');
    await expect(headline(page).getByText('nothing sent yet').first()).toBeVisible();
    await expect(page.getByText(/Not enough data in this period/)).toBeVisible();
    await expect(page.getByText(/No applications sent in this period/)).toBeVisible();
  });

  test('shows the headline numbers with the counts behind them', async ({ page }) => {
    await seed(page);
    await page.goto('/analytics');

    const h = headline(page);
    await expect(h.getByText('Applications').first()).toBeVisible();
    // Six sent in the window; 4 of 6 went beyond "sent", 1 reached an interview, 1 an offer.
    await expect(h.getByText('3 of 6').first()).toBeVisible();
    await expect(h.getByText('1 of 6')).toHaveCount(2);
    await expect(page.getByText('Everything here is from your own records')).toBeVisible();
  });

  test('says what the data is telling you, with the real numbers', async ({ page }) => {
    await seed(page);
    await page.goto('/analytics');
    const insights = page.getByRole('region', { name: 'What your data is telling you' });
    // Internship roles get answered more than full-time ones in this data: 2 of 3 against 0 of 3.
    await expect(
      insights.getByText(/Your response rate is higher for internship roles \(2 of 3, 67%\)/),
    ).toBeVisible();
    await expect(insights.getByText(/rests on|applications compared/).first()).toBeVisible();
  });

  test('filters by period, channel, company and role', async ({ page }) => {
    await seed(page);
    await page.goto('/analytics');
    const h = headline(page);

    // The last 7 days: nothing was sent.
    await page.getByLabel('Period').selectOption({ label: 'Last 7 days' });
    await expect(h.getByText('nothing sent yet').first()).toBeVisible();

    // All time reaches the old application.
    await page.getByLabel('Period').selectOption({ label: 'All time' });
    await expect(h.getByText('3 of 7').first()).toBeVisible();

    await page.getByLabel('Period').selectOption({ label: 'Last 30 days' });
    await expect(h.getByText('3 of 6').first()).toBeVisible();

    // On-campus only: the two campus applications, one beyond "sent".
    await page.getByRole('button', { name: 'On-campus', exact: true }).click();
    await expect(h.getByText('1 of 2').first()).toBeVisible();
    await page.getByRole('button', { name: 'All', exact: true }).click();

    // One company.
    await page.getByLabel('Company', { exact: true }).selectOption({ label: 'Acme' });
    await expect(h.getByText('2 of 2').first()).toBeVisible();
    await page.getByLabel('Company', { exact: true }).selectOption({ label: 'All companies' });

    // A role keyword.
    await page.getByLabel('Role', { exact: true }).fill('backend');
    await expect(h.getByText('1 of 2').first()).toBeVisible();
  });

  test('every chart can be read without seeing it', async ({ page }) => {
    await seed(page);
    await page.goto('/analytics');
    // Each chart is also a table of its numbers for assistive technology (UI 46).
    for (const caption of [
      'Application activity',
      'Placement funnel',
      'On-campus vs off-campus',
      'Response rate by company',
      'Preparation activity',
    ]) {
      await expect(page.locator('table.sr-only caption', { hasText: caption })).toHaveCount(1);
    }
    await expect(page.getByRole('region', { name: 'Placement funnel' })).toContainText('went on');
  });

  test('a custom range takes its own dates', async ({ page }) => {
    await seed(page);
    await page.goto('/analytics');
    await page.getByLabel('Period').selectOption({ label: 'Custom range' });
    await page.getByLabel('From').fill(daysAgo(21).slice(0, 10));
    await page.getByLabel('To', { exact: true }).fill(daysAgo(17).slice(0, 10));
    // Sent 20 and 18 days ago.
    await expect(headline(page).getByText('2 of 2').first()).toBeVisible();
  });
});
