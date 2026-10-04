import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';
const SITE = process.env.FIXTURE_SITE_ORIGIN ?? 'http://127.0.0.1:4011';

/**
 * Step 3.1 through the UI (FR-020 to FR-022, UI 17, UI 19).
 *
 * Most of this runs against the real API with the job endpoints answered by the
 * test, so it is about what the student sees: the dialog, the refusals, and how
 * Company Detail shows sourced facts. The last block runs the whole path (API,
 * queue, worker, fetch, model, database, screen) against fixture servers; it
 * needs the worker started with the fixture settings, so it only runs when
 * E2E_INGESTION_STACK=true (CI sets it; see e2e/support/fixture-server.mjs).
 */
test.describe('company ingestion', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Ingestion Student');
    await page.getByLabel('Email').fill(`e2e-ing-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  async function post<T>(page: Page, path: string, data: object): Promise<T> {
    const res = await page.request.post(`${API}${path}`, { data });
    if (!res.ok()) throw new Error(`${path} returned ${res.status()}`);
    return (await res.json()) as T;
  }

  async function openFind(page: Page) {
    await page.goto('/off-campus');
    await page.getByRole('button', { name: 'Find companies' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Add a company from a link' })).toBeVisible();
    return dialog;
  }

  test('Find companies opens a real dialog, and says what it reads and what it never does', async ({
    page,
  }) => {
    const dialog = await openFind(page);
    await expect(dialog).toContainText('robots.txt');
    await expect(dialog).toContainText('never reads LinkedIn');
    await expect(dialog.getByRole('button', { name: 'Company website' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('refuses a LinkedIn link before anything is sent', async ({ page }) => {
    let queued = 0;
    await page.route('**/ingestion', (route) => {
      queued += 1;
      return route.abort();
    });
    const dialog = await openFind(page);
    await dialog.getByLabel('Company website').fill('https://www.linkedin.com/company/acme');
    await dialog.getByRole('button', { name: 'Read it' }).click();
    await expect(dialog.getByRole('alert')).toContainText('does not read LinkedIn');
    await expect(dialog).toContainText('Paste the text you can see there instead');
    expect(queued).toBe(0);
  });

  test('asks for a proper link, enough text and a company for pasted text', async ({ page }) => {
    const dialog = await openFind(page);
    await dialog.getByLabel('Company website').fill('acme.com');
    await dialog.getByRole('button', { name: 'Read it' }).click();
    await expect(dialog.getByRole('alert')).toContainText('should start with https://');

    await dialog.getByRole('button', { name: 'Paste text' }).click();
    await expect(dialog).toContainText('Nothing is fetched from LinkedIn');
    await dialog.getByLabel('Text').fill('too short');
    await dialog.getByRole('button', { name: /Read/ }).click();
    await expect(dialog.getByRole('alert').first()).toBeVisible();
    await expect(dialog).toContainText('Which company is this about?');
    await expect(dialog).toContainText('at least 80 characters');
  });

  test('shows the job’s progress, then a plain way to open the result', async ({ page }) => {
    const company = await post<{ id: string }>(page, '/companies', { name: 'Acme Test' });
    await page.route('**/ingestion', (route) =>
      route.fulfill({ status: 202, json: { jobId: 'job-ok', status: 'QUEUED' } }),
    );
    await page.route('**/jobs/job-ok', (route) =>
      route.fulfill({
        json: {
          jobId: 'job-ok',
          status: 'SUCCEEDED',
          progress: 100,
          progressMessage: 'Added Acme Test from what its pages say.',
          resultRef: { entityType: 'Company', entityId: company.id },
        },
      }),
    );
    const dialog = await openFind(page);
    await dialog.getByLabel('Company website').fill('https://acme.example/');
    await dialog.getByRole('button', { name: 'Read it' }).click();
    await expect(dialog.getByRole('status')).toContainText(/Reading the page/);
    await expect(dialog).toContainText('Added Acme Test from what its pages say.');
    await dialog.getByRole('link', { name: 'Open company' }).click();
    await expect(page).toHaveURL(new RegExp(`/companies/${company.id}$`));
  });

  test('says why a read failed, and lets the student try again', async ({ page }) => {
    await page.route('**/ingestion', (route) =>
      route.fulfill({ status: 202, json: { jobId: 'job-bad', status: 'QUEUED' } }),
    );
    await page.route('**/jobs/job-bad', (route) =>
      route.fulfill({
        json: {
          jobId: 'job-bad',
          status: 'FAILED',
          progress: 10,
          failureReason:
            'The site asks automated tools not to read this page (robots.txt), so ColdPrep skipped it.',
        },
      }),
    );
    const dialog = await openFind(page);
    await dialog.getByLabel('Company website').fill('https://private.example/');
    await dialog.getByRole('button', { name: 'Read it' }).click();
    await expect(dialog.getByRole('alert')).toContainText('robots.txt');
    await dialog.getByRole('button', { name: 'Try again' }).click();
    await expect(dialog.getByLabel('Company website')).toBeVisible();
  });

  test('Add an application offers to read the posting instead', async ({ page }) => {
    await page.goto('/off-campus');
    await page.getByRole('button', { name: 'Add opportunity' }).click();
    await page.getByRole('button', { name: /Read it from a link or pasted text/ }).click();
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'Add a role from a posting' }),
    ).toBeVisible();
    await expect(page.getByRole('dialog').getByLabel('Link to the posting')).toBeVisible();
  });

  // ---- Company Detail: what was read, and where from ---------------------------

  const intelligence = (overrides: Record<string, unknown> = {}) => ({
    latest: {
      id: 'snap-1',
      summary: 'Acme builds payment APIs for developers.',
      isAiGenerated: true,
      promptVersion: 'company-extraction@1',
      modelVersion: 'test',
      retrievedAt: '2026-10-02T10:30:00.000Z',
      confidence: 'HIGH',
      hiringSignalFound: true,
      isDemo: false,
      data: {
        industry: 'Fintech',
        products: ['payment APIs'],
        technologies: ['Python', 'Go'],
        locations: ['Bengaluru'],
        openRoles: [{ title: 'Backend Intern', quote: 'Backend Intern, Bengaluru' }],
        droppedUngrounded: 1,
      },
      ...overrides,
    },
    history: [],
    sources: [
      {
        id: 's1',
        url: 'https://acme.example/',
        title: 'Acme',
        source: 'COMPANY_WEBSITE',
        excerpt: null,
        retrievedAt: '2026-10-02T10:30:00.000Z',
        confidence: 'HIGH',
        fetchSkipped: false,
        skipReason: null,
        snapshotId: 'snap-1',
        isDemo: false,
      },
      {
        id: 's2',
        url: 'https://acme.example/about',
        title: null,
        source: 'COMPANY_WEBSITE',
        excerpt: null,
        retrievedAt: '2026-10-02T10:30:00.000Z',
        confidence: 'LOW',
        fetchSkipped: true,
        skipReason: 'ROBOTS_DISALLOWED',
        snapshotId: 'snap-1',
        isDemo: false,
      },
    ],
  });

  test('Company Detail shows the AI summary as AI, with its date, confidence and sources', async ({
    page,
  }) => {
    const company = await post<{ id: string }>(page, '/companies', {
      name: 'Acme',
      domain: 'acme.example',
      websiteUrl: 'https://acme.example',
    });
    await page.route(`**/companies/${company.id}/intelligence`, (route) =>
      route.fulfill({ json: intelligence() }),
    );
    await page.goto(`/companies/${company.id}`);

    const about = page.getByRole('region', { name: 'About' });
    await expect(about.getByText('AI summary')).toBeVisible();
    await expect(about).toContainText('Acme builds payment APIs for developers.');
    await expect(about).toContainText('High confidence');
    await expect(about).toContainText('Read 2 Oct');
    await expect(about).toContainText('Python');
    // What the pages said when read, never a claim that they are hiring now.
    await expect(about).toContainText('Its pages listed Backend Intern when they were read on');
    await expect(about).toContainText('Check the careers page before you rely on it');
    await expect(about).toContainText('1 detail the AI suggested could not be found');

    const sources = page.getByRole('region', { name: 'Sources' });
    await expect(sources.getByRole('link', { name: 'Acme', exact: true })).toHaveAttribute(
      'href',
      'https://acme.example/',
    );
    await expect(sources).toContainText(
      'Skipped. The site asks automated tools not to read this page.',
    );
    await expect(sources).toContainText('Company website');
  });

  test('without a hiring signal it says so plainly, and does not say they are hiring', async ({
    page,
  }) => {
    const company = await post<{ id: string }>(page, '/companies', { name: 'Quiet Co' });
    await page.route(`**/companies/${company.id}/intelligence`, (route) =>
      route.fulfill({
        json: intelligence({
          hiringSignalFound: false,
          data: { products: [], technologies: [], locations: [], openRoles: [] },
        }),
      }),
    );
    await page.goto(`/companies/${company.id}`);
    const about = page.getByRole('region', { name: 'About' });
    await expect(about).toContainText('No open roles were listed on the pages read on');
    await expect(about).toContainText('does not mean they are not hiring');
    await expect(about).not.toContainText('Its pages listed');
  });

  test('with nothing read yet, it offers to read the website', async ({ page }) => {
    const company = await post<{ id: string }>(page, '/companies', {
      name: 'Fresh Co',
      domain: 'fresh.example',
      websiteUrl: 'https://fresh.example',
    });
    await page.goto(`/companies/${company.id}`);
    const about = page.getByRole('region', { name: 'About' });
    await expect(about.getByText('Nothing has been read for this company yet.')).toBeVisible();
    await about.getByRole('button', { name: 'Read its website' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: 'Update Fresh Co from its website' }),
    ).toBeVisible();
    await expect(dialog.getByLabel('Company website')).toHaveValue('https://fresh.example');
  });

  test('a role shows what it asks for, required apart from nice to have', async ({ page }) => {
    const company = await post<{ id: string }>(page, '/companies', { name: 'Acme' });
    const opp = await post<{ id: string }>(page, '/opportunities', {
      companyId: company.id,
      title: 'Backend Intern',
      type: 'INTERNSHIP',
    });
    // Only the API call: the page itself is also at /companies/<id>, on another origin.
    const apiOrigin = new URL(API).origin;
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === `/companies/${company.id}`,
      async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as { opportunities: Record<string, unknown>[] };
        body.opportunities[0] = {
          ...body.opportunities[0],
          id: opp.id,
          status: 'OPEN',
          source: 'JOB_POSTING',
          description: 'Build payment APIs with the platform team.',
          sourceUrl: 'https://acme.example/careers/backend-intern',
          requirements: [
            {
              id: 'r1',
              label: 'Python',
              rawText: 'Strong Python skills',
              kind: 'SKILL',
              isMandatory: true,
              minYears: null,
              skill: { id: 'k1', name: 'Python' },
            },
            {
              id: 'r2',
              label: 'FastAPI',
              rawText: 'Familiarity with FastAPI',
              kind: 'SKILL',
              isMandatory: false,
              minYears: null,
              skill: null,
            },
          ],
        };
        await route.fulfill({ response: res, json: body });
      },
    );
    await page.goto(`/companies/${company.id}`);

    const roles = page.getByRole('region', { name: 'Roles' });
    await expect(roles).toContainText('Posting is open');
    await expect(roles.getByText('Required')).toBeVisible();
    await expect(roles.getByText('Nice to have')).toBeVisible();
    await expect(roles.getByText('Python', { exact: true })).toHaveAttribute(
      'title',
      'From the posting: “Strong Python skills”',
    );
    await expect(roles).toContainText('1 of 2 match skills ColdPrep knows');
    await expect(roles.getByText('AI summary')).toBeVisible();
    await expect(roles.getByRole('link', { name: 'Read from this posting' })).toBeVisible();
  });

  // ---- the whole path ------------------------------------------------------------

  test.describe('against the fixture site and model', () => {
    test.skip(
      process.env.E2E_INGESTION_STACK !== 'true',
      'Needs the worker started with the fixture settings (E2E_INGESTION_STACK=true).',
    );

    test('a company link becomes a sourced company, and reading it again changes nothing', async ({
      page,
    }) => {
      const dialog = await openFind(page);
      await dialog.getByLabel('Company website').fill(`${SITE}/`);
      await dialog.getByRole('button', { name: 'Read it' }).click();
      await expect(dialog).toContainText('Added Acme from what its pages say.', {
        timeout: 60_000,
      });
      // The about page was read; the page robots disallows was never even linked to a read.
      await dialog.getByRole('link', { name: 'Open company' }).click();

      const about = page.getByRole('region', { name: 'About' });
      await expect(about.getByText('AI summary')).toBeVisible();
      await expect(about).toContainText('Acme builds payment APIs for developers.');
      await expect(about).toContainText('Python');
      await expect(about).toContainText('Its pages listed Backend Intern');
      // The hidden "Acme is hiring 500 people" text on the page was never shown to the model.
      await expect(page.getByText('hiring 500')).toHaveCount(0);

      const sources = page.getByRole('region', { name: 'Sources' });
      await expect(sources).toContainText('Company website');
      await expect(sources).toContainText('Careers page');
      await expect(sources.getByText(/Skipped/)).toHaveCount(0);

      // A second read: same pages, so nothing to do.
      await about.getByRole('button', { name: 'Read its website again' }).click();
      const again = page.getByRole('dialog');
      await again.getByRole('button', { name: 'Read it' }).click();
      await expect(again).toContainText('Nothing has changed', { timeout: 60_000 });
    });

    test('a posting link adds the role with requirements, drops what it did not say, and does not duplicate', async ({
      page,
    }) => {
      const dialog = await openFind(page);
      await dialog.getByRole('button', { name: 'Job posting link' }).click();
      await dialog.getByLabel('Link to the posting').fill(`${SITE}/careers/backend-intern`);
      await dialog.getByRole('button', { name: 'Read the posting' }).click();
      await expect(dialog).toContainText('Added Backend Intern at Acme', { timeout: 60_000 });
      await dialog.getByRole('link', { name: 'Open company' }).click();

      const roles = page.getByRole('region', { name: 'Roles' });
      await expect(roles.getByText('Backend Intern').first()).toBeVisible();
      await expect(roles).toContainText('Posting is open');
      await expect(roles.getByText('Python', { exact: true })).toBeVisible();
      await expect(roles.getByText('Final-year B.Tech')).toBeVisible();
      // "Five years of Rust" is not in the posting, so it is not a requirement.
      await expect(roles.getByText('Rust')).toHaveCount(0);

      // Track it, then read the same posting again: still one role.
      await roles.getByRole('button', { name: 'Track' }).click();
      await expect(page.getByText('Added to your pipeline')).toBeVisible();
      await roles.getByRole('button', { name: 'Add from a posting' }).click();
      const again = page.getByRole('dialog');
      await again.getByLabel('Link to the posting').fill(`${SITE}/careers/backend-intern`);
      await again.getByRole('button', { name: 'Read the posting' }).click();
      await expect(again).toContainText('Nothing has changed', { timeout: 60_000 });
      await page.keyboard.press('Escape');
      await expect(
        page.getByRole('region', { name: 'Roles' }).getByText('Backend Intern'),
      ).toHaveCount(1);
    });

    test('a page that robots.txt disallows is refused, and says so', async ({ page }) => {
      const dialog = await openFind(page);
      await dialog.getByLabel('Company website').fill(`${SITE}/private/team`);
      await dialog.getByRole('button', { name: 'Read it' }).click();
      await expect(dialog.getByRole('alert')).toContainText('robots.txt', { timeout: 60_000 });
    });
  });
});
