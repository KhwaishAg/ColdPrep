import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';
const SITE = process.env.FIXTURE_SITE_ORIGIN ?? 'http://127.0.0.1:4011';

/**
 * Step 3.2 through the UI (FR-023, UI 18, UI 19).
 *
 * Most of this shows what the student sees from a fit the test supplies, so it is
 * about presentation and wording: a number beside a band, the evidence and gaps
 * under it, AI marked as AI, and a plain notice when the profile or role has
 * moved on. The last block runs the whole path against the fixture site and model
 * (E2E_INGESTION_STACK=true; see e2e/support/fixture-server.mjs).
 */
test.describe('how you fit a role', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Fit Student');
    await page.getByLabel('Email').fill(`e2e-fit-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  async function call<T>(
    page: Page,
    method: 'post' | 'patch',
    path: string,
    data: object,
  ): Promise<T> {
    const res = await page.request[method](`${API}${path}`, { data });
    if (!res.ok()) throw new Error(`${path} returned ${res.status()}`);
    return (await res.json()) as T;
  }

  /** A company with one role, whose requirements and fit the test supplies. */
  async function roleWith(page: Page, fit: object | null, requirements = true) {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    const opp = await call<{ id: string }>(page, 'post', '/opportunities', {
      companyId: company.id,
      title: 'Backend Intern',
      type: 'INTERNSHIP',
    });
    const apiOrigin = new URL(API).origin;
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === `/companies/${company.id}`,
      async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as { opportunities: Record<string, unknown>[] };
        body.opportunities[0] = {
          ...body.opportunities[0],
          requirements: requirements
            ? [
                {
                  id: 'r1',
                  label: 'Python',
                  rawText: 'Strong Python skills',
                  kind: 'SKILL',
                  isMandatory: true,
                  minYears: null,
                  skill: null,
                },
              ]
            : [],
        };
        await route.fulfill({ response: res, json: body });
      },
    );
    if (fit) {
      await page.route(`**/opportunities/${opp.id}/fit`, (route) => route.fulfill({ json: fit }));
    }
    return { company, opp };
  }

  const evidence = (over: object = {}) => ({
    requirementId: 'r1',
    requirement: 'Python',
    rawText: 'Strong Python skills',
    kind: 'SKILL',
    isMandatory: true,
    strength: 'STRONG',
    evidenceType: 'PROJECT',
    evidenceId: 'p1',
    evidenceName: 'Ticket router',
    how: 'You list Python (advanced), backed by Ticket router.',
    unsupported: false,
    viaAi: false,
    quote: null,
    ...over,
  });
  const gap = (over: object = {}) => ({
    requirementId: 'r2',
    requirement: 'Kubernetes',
    rawText: 'Experience with Kubernetes',
    isMandatory: true,
    severity: 'HIGH',
    reason: 'Kubernetes is not in your profile.',
    suggestion: 'If you have used Kubernetes, add it with a project that shows it.',
    ...over,
  });
  const fitData = (latest: object | null, over: object = {}) => ({
    latest: latest && {
      id: 'f1',
      score: 72,
      band: 'GOOD',
      scoredCount: 5,
      evidence: [evidence()],
      gaps: [gap()],
      notes: [{ kind: 'INFO', text: 'It is in Bengaluru, one of your preferred places.' }],
      summary: 'Good alignment: your profile has something for 4 of the 5 requirements.',
      summaryIsAi: false,
      modelVersion: 'fit-engine@1',
      isDemo: false,
      createdAt: '2026-10-04T10:00:00.000Z',
      ...latest,
    },
    history: [{ id: 'f1', score: 72, band: 'GOOD', createdAt: '2026-10-04T10:00:00.000Z' }],
    stale: false,
    profileReady: true,
    requirementCount: 5,
    ...over,
  });

  const panel = (page: Page) => page.getByRole('region', { name: 'Your fit with this role' });

  test('shows the number beside its band, with the evidence and the gaps under it', async ({
    page,
  }) => {
    const { company } = await roleWith(page, fitData({}));
    await page.goto(`/companies/${company.id}`);
    const p = panel(page);
    await expect(p.locator('[title^="Good alignment"]')).toContainText('72% match');
    await expect(p).toContainText('72% match');

    await expect(p.getByRole('heading', { name: /Why you fit/ })).toBeVisible();
    await expect(p).toContainText('Python');
    await expect(p).toContainText('You list Python (advanced), backed by Ticket router.');
    await expect(p.getByRole('link', { name: 'See in your profile' })).toHaveAttribute(
      'href',
      '/profile',
    );

    await expect(p.getByRole('heading', { name: /Potential gaps/ })).toBeVisible();
    await expect(p).toContainText('Kubernetes');
    await expect(p).toContainText('Must-have');
    await expect(p).toContainText(
      'If you have used Kubernetes, add it with a project that shows it.',
    );
    await expect(p).toContainText('one of your preferred places');
  });

  test('a gap can become a task, linked to the company, with the check’s own advice', async ({
    page,
  }) => {
    const { company } = await roleWith(page, fitData({}));
    await page.goto(`/companies/${company.id}`);
    const p = panel(page);
    await p.getByRole('button', { name: 'Add as a task' }).first().click();
    await expect(p.getByText('Added to your tasks')).toBeVisible();

    const board = await page.request.get(`${API}/tasks/board`);
    const columns = (await board.json()) as {
      columns: {
        tasks: {
          title: string;
          description: string | null;
          priority: string;
          company: { id: string } | null;
        }[];
      }[];
    };
    const task = columns.columns
      .flatMap((c) => c.tasks)
      .find((t) => t.title.startsWith('Close the gap:'));
    expect(task).toBeTruthy();
    expect(task?.title).toContain('Kubernetes');
    expect(task?.priority).toBe('MUST_DO');
    expect(task?.description).toContain('Backend Intern');
    expect(task?.company?.id).toBe(company.id);
  });

  test('marks what a model wrote as AI, and what it found, but never the number', async ({
    page,
  }) => {
    const { company } = await roleWith(
      page,
      fitData({
        summaryIsAi: true,
        summary: 'You cover the core of this role. Kubernetes is the one gap.',
        evidence: [
          evidence(),
          evidence({
            requirementId: 'r3',
            requirement: 'Distributed systems',
            strength: 'PARTIAL',
            isMandatory: false,
            viaAi: true,
            quote: 'REST API',
            how: 'Your project Ticket router appears to cover this.',
          }),
        ],
      }),
    );
    await page.goto(`/companies/${company.id}`);
    const p = panel(page);
    await expect(p.getByText('AI summary')).toBeVisible();
    await expect(p).toContainText('You cover the core of this role.');
    await expect(p.getByText('AI found')).toBeVisible();
    await expect(p).toContainText('From your profile: “REST API”');
    await p.getByText('How this is worked out').click();
    await expect(p).toContainText('The number comes from these rules, not from a model.');
  });

  test('without a model’s summary the plain sentence is not dressed as AI', async ({ page }) => {
    const { company } = await roleWith(page, fitData({}));
    await page.goto(`/companies/${company.id}`);
    await expect(panel(page)).toContainText(
      'Good alignment: your profile has something for 4 of the 5',
    );
    await expect(panel(page).getByText('AI summary')).toHaveCount(0);
  });

  test('says when the profile or the role has changed since', async ({ page }) => {
    const { company } = await roleWith(page, fitData({}, { stale: true }));
    await page.goto(`/companies/${company.id}`);
    await expect(panel(page)).toContainText(
      'Your profile or this role has changed since this was worked out.',
    );
    await expect(panel(page).getByRole('button', { name: 'Check again' })).toBeVisible();
  });

  test('does not pretend to a number when there is too little to judge', async ({ page }) => {
    const { company } = await roleWith(
      page,
      fitData({
        score: null,
        band: null,
        evidence: [],
        gaps: [],
        summary:
          'This role lists too few requirements to judge a fit. Add the requirements, or read the posting again.',
      }),
    );
    await page.goto(`/companies/${company.id}`);
    await expect(panel(page)).toContainText('Not enough to judge');
    await expect(panel(page)).not.toContainText('% match');
  });

  test('asks for a profile when there is nothing to compare', async ({ page }) => {
    const { company } = await roleWith(page, fitData(null, { profileReady: false }));
    await page.goto(`/companies/${company.id}`);
    const p = panel(page);
    await expect(p).toContainText('There is nothing in your profile to compare yet.');
    await expect(
      p.getByRole('link', { name: 'Add skills, projects or experience' }),
    ).toHaveAttribute('href', '/profile');
    await expect(p.getByRole('button', { name: /Check/ })).toHaveCount(0);
  });

  test('says when a role has no requirements to compare', async ({ page }) => {
    const { company } = await roleWith(page, fitData(null, { requirementCount: 0 }), false);
    await page.goto(`/companies/${company.id}`);
    await expect(panel(page)).toContainText('This role has no requirements recorded');
  });

  test('checking shows real progress and then the result', async ({ page }) => {
    const { company, opp } = await roleWith(page, null);
    let checked = false;
    await page.route(`**/opportunities/${opp.id}/fit`, (route) =>
      route.fulfill({ json: checked ? fitData({}) : fitData(null) }),
    );
    await page.route(`**/opportunities/${opp.id}/fit-assessment`, (route) =>
      route.fulfill({ status: 202, json: { jobId: 'fit-job', status: 'QUEUED' } }),
    );
    await page.route('**/jobs/fit-job', (route) => {
      checked = true;
      return route.fulfill({
        json: {
          jobId: 'fit-job',
          status: 'SUCCEEDED',
          progress: 100,
          progressMessage: 'Checked how you fit: 72% match.',
        },
      });
    });
    await page.goto(`/companies/${company.id}`);
    const p = panel(page);
    await expect(p).toContainText('Not checked yet.');
    await p.getByRole('button', { name: 'Check how you fit' }).click();
    await expect(p.getByRole('status')).toContainText('Comparing against your profile');
    await expect(p).toContainText('72% match', { timeout: 15_000 });
  });

  test('a pipeline card carries the fit as an icon and a figure, with the band for screen readers', async ({
    page,
  }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    const opp = await call<{ id: string }>(page, 'post', '/opportunities', {
      companyId: company.id,
      title: 'Backend Intern',
      type: 'INTERNSHIP',
    });
    await call(page, 'post', '/applications', { opportunityId: opp.id, channel: 'OFF_CAMPUS' });
    const apiOrigin = new URL(API).origin;
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === '/applications',
      async (route) => {
        const res = await route.fetch();
        const rows = (await res.json()) as { opportunity: Record<string, unknown> }[];
        for (const row of rows) {
          row.opportunity.fitAssessments = [
            { id: 'f1', score: 82, band: 'STRONG', createdAt: '2026-10-04T10:00:00.000Z' },
          ];
        }
        await route.fulfill({ response: res, json: rows });
      },
    );
    await page.goto('/off-campus');
    const card = page.getByText('Fit 82%');
    await expect(card).toBeVisible();
    await expect(page.getByText(', Strong alignment')).toBeAttached();
  });

  // ---- the whole path ------------------------------------------------------------

  test.describe('against the fixture site and model', () => {
    test.skip(
      process.env.E2E_INGESTION_STACK !== 'true',
      'Needs the worker started with the fixture settings (E2E_INGESTION_STACK=true).',
    );

    test('reading a posting shows how you fit it, and a model words it without changing the score', async ({
      page,
    }) => {
      // A profile with something to compare: Python backed by a project that also uses FastAPI.
      await call(page, 'patch', '/me/profile', {
        degree: 'B.Tech',
        branch: 'CSE',
        graduationYear: new Date().getFullYear() + 1,
        preferredLocations: ['Bengaluru'],
      });
      const project = await call<{ id: string }>(page, 'post', '/me/projects', {
        name: 'Ticket router',
        description: 'Routes helpdesk tickets using a small classifier and a REST API.',
        stack: ['Python', 'PostgreSQL', 'FastAPI'],
      });
      await call(page, 'post', '/me/skills', {
        skillName: 'Python',
        proficiency: 'ADVANCED',
        projectIds: [project.id],
      });

      await page.goto('/off-campus');
      await page.getByRole('button', { name: 'Find companies' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button', { name: 'Job posting link' }).click();
      await dialog.getByLabel('Link to the posting').fill(`${SITE}/careers/backend-intern`);
      await dialog.getByRole('button', { name: 'Read the posting' }).click();
      // The role is saved, and its fit comes with it (rules only; no model yet).
      await expect(dialog).toContainText('Your fit:', { timeout: 60_000 });
      await dialog.getByRole('link', { name: 'Open company' }).click();

      const p = panel(page);
      await expect(p.getByRole('heading', { name: /Why you fit/ })).toBeVisible({
        timeout: 30_000,
      });
      await expect(p).toContainText('% match');
      // Python through the project, FastAPI through the project's stack, eligibility through the profile.
      await expect(p).toContainText('backed by Ticket router');
      await expect(p).toContainText('FastAPI');
      await expect(p).toContainText('Final-year B.Tech');
      // React is asked for and not in the profile.
      await expect(p.getByRole('heading', { name: /Potential gaps/ })).toBeVisible();
      await expect(p).toContainText('React is not in your profile.');
      await expect(p.getByText('AI summary')).toHaveCount(0);
      const before = (await p.textContent())?.match(/(\d+)% match/)?.[1];

      // Ask for the write-up: the model's sentence appears, the invented match is dropped, and the number holds.
      await p.getByRole('button', { name: 'Check again' }).click();
      await expect(p.getByText('AI summary')).toBeVisible({ timeout: 60_000 });
      await expect(p).toContainText('React is the one gap worth closing before you apply.');
      await expect(p.getByText('AI found')).toHaveCount(0);
      expect((await p.textContent())?.match(/(\d+)% match/)?.[1]).toBe(before);

      // Asked again with nothing changed, it leaves the earlier check alone.
      await p.getByRole('button', { name: 'Check again' }).click();
      await expect(p.getByText('AI summary')).toBeVisible();

      // The pipeline card carries it.
      await page.getByRole('button', { name: 'Track' }).click();
      await page.goto('/off-campus');
      await expect(page.getByText(/Fit \d+%/)).toBeVisible();
    });
  });
});
