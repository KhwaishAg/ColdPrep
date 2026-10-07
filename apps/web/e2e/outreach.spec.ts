import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  buildDraftContext,
  checkDraft,
  personalization,
  templateDraft,
  type DraftSource,
} from '@coldprep/shared';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 3.3 through the UI (FR-024, FR-025, FR-026, UI 20).
 *
 * Most of this serves the composer a draft the test builds, so it is about what the
 * student sees and can do: the three parts of the editor, AI marked as AI, checks that
 * react as they type, a preview, and a send that asks first and cannot go yet. The last
 * block runs the whole path (API, queue, worker, model, checks, database, screen)
 * against the fixture model (E2E_INGESTION_STACK=true; see e2e/support/fixture-server.mjs).
 */
const SOURCE: DraftSource = {
  student: {
    name: 'Asha Rao',
    headline: null,
    summary: null,
    college: 'NIT Warangal',
    degree: 'B.Tech',
    branch: 'CSE',
    graduationYear: 2027,
    githubUrl: null,
    linkedinUrl: null,
    portfolioUrl: null,
  },
  projects: [
    {
      id: 'p1',
      name: 'DriftWatch',
      description: 'Watches deployed models for data drift.',
      stack: ['Python'],
      metrics: ['Cut false alerts by 40%'],
      isHighlighted: true,
    },
  ],
  experiences: [],
  skills: [{ skillId: 'k1', name: 'Python', proficiency: 'ADVANCED', backed: true }],
  company: {
    name: 'XYZ AI',
    domain: 'xyz.ai',
    websiteUrl: 'https://xyz.ai',
    about: 'XYZ AI builds observability tools for machine learning.',
    products: ['ML observability'],
    technologies: ['Kubernetes'],
    locations: ['Bengaluru'],
    hiringSignal: false,
  },
  role: {
    title: 'ML Engineering Intern',
    type: 'INTERNSHIP',
    location: 'Bengaluru',
    fromPosting: true,
    requirements: [{ label: 'Python', isMandatory: true }],
  },
  contact: { name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
  relevantKeys: ['project:p1'],
};

const context = buildDraftContext(SOURCE);
const plain = templateDraft(context);

const detail = (over: Record<string, unknown> = {}) => {
  const draft = { subject: plain.subject, body: plain.body };
  return {
    id: 'draft-1',
    status: 'DRAFT',
    subject: draft.subject,
    isDemo: false,
    updatedAt: '2026-10-07T10:00:00.000Z',
    company: { id: 'c1', name: 'XYZ AI', logoUrl: null, domain: 'xyz.ai' },
    contact: { id: 't1', name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
    opportunity: {
      id: 'o1',
      title: 'ML Engineering Intern',
      type: 'INTERNSHIP',
      location: 'Bengaluru',
    },
    draft: {
      id: 'd1',
      version: 1,
      ...draft,
      isAiGenerated: true,
      promptVersion: 'email-draft@1',
      modelVersion: 'draft-checks@1+test',
      groundingRefs: plain.usedFacts,
      editedByUserAt: null,
      createdAt: '2026-10-07T10:00:00.000Z',
    },
    versions: [
      {
        id: 'd1',
        version: 1,
        isAiGenerated: true,
        editedByUserAt: null,
        createdAt: '2026-10-07T10:00:00.000Z',
      },
    ],
    contacts: [
      { id: 't1', name: 'Rahul Sharma', role: 'AI Engineering', email: 'rahul@xyz.ai' },
      { id: 't2', name: 'Priya Nair', role: null, email: null },
    ],
    context,
    panel: personalization(context, draft),
    issues: checkDraft(draft, context),
    recipientHasEmail: true,
    send: {
      available: false,
      reason: 'Sending needs your email connected, and that arrives in the next step.',
    },
    ...over,
  };
};

test.describe('the outreach composer', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Outreach Student');
    await page.getByLabel('Email').fill(`e2e-out-${randomUUID().slice(0, 12)}@example.test`);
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

  /** Serves a draft to the composer, and records what it saves. */
  async function serve(page: Page, data = detail()) {
    const saved: { subject: string; body: string }[] = [];
    const apiOrigin = new URL(API).origin;
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === '/outreach/draft-1',
      (route) => route.fulfill({ json: data }),
    );
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === '/outreach/draft-1/draft',
      async (route) => {
        saved.push(route.request().postDataJSON() as { subject: string; body: string });
        await route.fulfill({ json: { id: 'd2', version: 2 } });
      },
    );
    return saved;
  }

  const open = (page: Page) => page.goto('/off-campus/outreach/draft-1');

  test('is an email editor with the recipient, the email and what it draws on', async ({
    page,
  }) => {
    await serve(page);
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Email to Rahul Sharma');
    await expect(page.getByRole('region', { name: 'Recipient' })).toContainText('rahul@xyz.ai');
    await expect(page.getByRole('region', { name: 'Recipient' })).toContainText('AI Engineering');
    const email = page.getByRole('region', { name: 'Email' });
    await expect(email.getByLabel('Subject')).toHaveValue('ML Engineering Intern at XYZ AI');
    await expect(email.getByLabel('Message')).toContainText('Hi Rahul,');
    const panel = page.getByRole('region', { name: 'Personalization' });
    await expect(panel).toContainText('Company signals');
    await expect(panel).toContainText('Your relevant experience');
    await expect(panel.getByText('DriftWatch')).toBeVisible();
    await expect(
      panel.getByRole('progressbar', { name: 'Personalization strength' }),
    ).toBeVisible();
    await expect(
      page.getByText('You read and approve every email. Nothing is sent without you.'),
    ).toBeVisible();
  });

  test('says what is a model’s and what is the student’s', async ({ page }) => {
    await serve(page);
    await open(page);
    await expect(page.getByText('AI-written draft')).toBeVisible();
    await expect(page.getByText('Not edited yet')).toBeVisible();
    await page.getByLabel('Message').fill('Hi Rahul,\n\nMy own words.\n\nBest,\nAsha Rao');
    await expect(page.getByText('AI-written draft')).toHaveCount(0);
    await expect(page.getByText('Edited by you.')).toBeVisible();
  });

  test('shows what it drew on, and what it left out', async ({ page }) => {
    await serve(page);
    await open(page);
    const panel = page.getByRole('region', { name: 'Personalization' });
    await expect(panel.getByText('ML observability (used in this email)')).toBeAttached();
    await expect(panel.getByText('Kubernetes (not used yet)')).toBeAttached();
    await panel.getByText('How this is worked out').click();
    await expect(panel).toContainText('Greets the contact by name');
    await expect(panel).toContainText('It is not an AI’s opinion');
  });

  test('checks every claim as the student types, and says what to fix', async ({ page }) => {
    await serve(page);
    await open(page);
    const checks = page.getByRole('region', { name: 'Checks' });
    await expect(checks).toContainText('Everything in this email comes from your profile');

    const message = page.getByLabel('Message');
    const original = await message.inputValue();
    await message.fill(
      `${original}\n\nP.S. My model improved accuracy by 95% for a million users.`,
    );
    await expect(checks).toContainText('Fix before sending');
    await expect(checks).toContainText('“95” is not a figure in your profile');

    await message.fill(`${original}\n\nIt was great speaking with you last week.`);
    await expect(checks).toContainText('suggests you have already spoken');

    await message.fill(`${original}\n\nI have also used PyTorch.`);
    await expect(checks).toContainText('“PyTorch” is not in your profile');

    await message.fill(original);
    await expect(checks).toContainText('Everything in this email comes from your profile');
  });

  test('personalization follows the edit', async ({ page }) => {
    await serve(page);
    await open(page);
    const bar = page.getByRole('region', { name: 'Personalization' }).getByRole('progressbar');
    const before = Number(await bar.getAttribute('aria-valuenow'));
    expect(before).toBeGreaterThan(40);
    await page.getByLabel('Subject').fill('Hello');
    await page.getByLabel('Message').fill('Hello,\n\nI am a student.\n\nBest,\nAsha Rao');
    await expect(bar).toHaveAttribute('aria-valuenow', '0');
  });

  test('saves only when there is something to save, and keeps what was typed', async ({ page }) => {
    const saved = await serve(page);
    await open(page);
    const save = page.getByRole('button', { name: 'Save draft' });
    await expect(save).toBeDisabled();
    await page.getByLabel('Subject').fill('A better subject');
    await expect(page.getByText('unsaved changes')).toBeVisible();
    await save.click();
    await expect.poll(() => saved.length).toBe(1);
    expect(saved[0]).toMatchObject({ subject: 'A better subject' });
    expect(saved[0]?.body).toContain('Hi Rahul,');
  });

  test('previews the email as it will read, and sends nothing', async ({ page }) => {
    await serve(page);
    await open(page);
    await page.getByRole('button', { name: 'Preview' }).click();
    const dialog = page.getByRole('dialog', { name: 'Preview' });
    await expect(dialog).toContainText('Nothing is sent from here.');
    await expect(dialog).toContainText('Rahul Sharma <rahul@xyz.ai>');
    await expect(dialog).toContainText('Asha Rao');
    await expect(dialog.getByTestId('preview-body')).toContainText('Hi Rahul,');
    await dialog.getByRole('button', { name: 'Back to editing' }).click();
    await expect(dialog).toBeHidden();
  });

  test('asks before sending, and for now cannot (FR-026)', async ({ page }) => {
    await serve(page);
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    const dialog = page.getByRole('dialog', { name: 'Send this email?' });
    await expect(dialog).toContainText(
      'You’re about to send this email from your connected account.',
    );
    await expect(dialog).toContainText('Rahul Sharma');
    await expect(dialog).toContainText('arrives in the next step');
    await expect(dialog.getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    await expect(dialog.getByRole('link', { name: 'Open Integrations' })).toHaveAttribute(
      'href',
      '/integrations',
    );
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
  });

  test('a draft to a team, with no contact, says how to address a person', async ({ page }) => {
    const team = buildDraftContext({ ...SOURCE, contact: null });
    const draft = templateDraft(team);
    await serve(
      page,
      detail({
        contact: null,
        context: team,
        draft: { ...detail().draft, subject: draft.subject, body: draft.body },
        panel: personalization(team, draft),
        issues: [],
        recipientHasEmail: false,
      }),
    );
    await open(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Email to XYZ AI team');
    await expect(page.getByRole('region', { name: 'Recipient' })).toContainText(
      'addressed to the team',
    );
    await expect(page.getByLabel('Message')).toContainText('Hello XYZ AI team,');
  });

  test('warns that a contact has no address to send to', async ({ page }) => {
    await serve(
      page,
      detail({
        contact: { id: 't2', name: 'Priya Nair', role: null, email: null },
        recipientHasEmail: false,
      }),
    );
    await open(page);
    await expect(page.getByRole('region', { name: 'Recipient' })).toContainText(
      'There is no email address for Priya Nair yet',
    );
  });

  test('keeps earlier versions, and brings one back', async ({ page }) => {
    const restored: string[] = [];
    await serve(
      page,
      detail({
        versions: [
          {
            id: 'd2',
            version: 2,
            isAiGenerated: false,
            editedByUserAt: '2026-10-07T11:00:00.000Z',
            createdAt: '2026-10-07T11:00:00.000Z',
          },
          {
            id: 'd1',
            version: 1,
            isAiGenerated: true,
            editedByUserAt: null,
            createdAt: '2026-10-07T10:00:00.000Z',
          },
        ],
      }),
    );
    await page.route('**/outreach/draft-1/draft/restore/1', (route) => {
      restored.push('1');
      return route.fulfill({ json: { id: 'd3', version: 3 } });
    });
    await open(page);
    const versions = page.getByRole('region', { name: 'Earlier versions' });
    await expect(versions).toContainText('Version 1');
    await expect(versions).toContainText('AI-written');
    await versions.getByRole('button', { name: 'Bring back' }).click();
    await expect.poll(() => restored.length).toBe(1);
  });

  test('discarding asks twice, then leaves', async ({ page }) => {
    await serve(page);
    await page.route('**/outreach/draft-1', async (route) => {
      if (route.request().method() === 'DELETE') await route.fulfill({ status: 204 });
      else await route.fallback();
    });
    await open(page);
    await page.getByRole('button', { name: 'Discard draft' }).click();
    await page.getByRole('button', { name: 'Confirm discard' }).click();
    await expect(page).toHaveURL(/\/off-campus$/);
  });

  test('does not run off the side of a phone', async ({ page }) => {
    await serve(page);
    await open(page);
    await expect(page.getByLabel('Message')).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth - (window.visualViewport?.width ?? window.innerWidth),
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  // ---- the lists and the way in --------------------------------------------------

  test('the Outreach tab says what to do when there is nothing yet', async ({ page }) => {
    await page.goto('/off-campus');
    await page.getByRole('tab', { name: 'outreach' }).click();
    await expect(page.getByText('No emails yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to companies' })).toBeVisible();
  });

  test('the Outreach tab lists drafts, with the AI ones marked', async ({ page }) => {
    const apiOrigin = new URL(API).origin;
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === '/outreach',
      (route) =>
        route.fulfill({
          json: [
            {
              id: 'draft-1',
              status: 'DRAFT',
              subject: 'ML Engineering Intern at XYZ AI',
              updatedAt: new Date().toISOString(),
              isDemo: false,
              company: { id: 'c1', name: 'XYZ AI', logoUrl: null },
              contact: { id: 't1', name: 'Rahul Sharma' },
              opportunity: { id: 'o1', title: 'ML Engineering Intern' },
              draft: { version: 1, isAiGenerated: true, editedByUserAt: null },
            },
            {
              id: 'draft-2',
              status: 'DRAFT',
              subject: 'Interested in Plain Co',
              updatedAt: new Date().toISOString(),
              isDemo: false,
              company: { id: 'c2', name: 'Plain Co', logoUrl: null },
              contact: null,
              opportunity: null,
              draft: { version: 2, isAiGenerated: false, editedByUserAt: new Date().toISOString() },
            },
          ],
        }),
    );
    await page.goto('/off-campus');
    await page.getByRole('tab', { name: 'outreach' }).click();
    const list = page.getByRole('region', { name: 'Outreach' });
    await expect(list).toContainText('To Rahul Sharma · XYZ AI · ML Engineering Intern');
    await expect(list.getByText('AI draft')).toHaveCount(1);
    await expect(list).toContainText('To the Plain Co team');
    await expect(list.getByText('Edited')).toHaveCount(1);
    await expect(
      list.getByRole('link', { name: 'ML Engineering Intern at XYZ AI' }),
    ).toHaveAttribute('href', '/off-campus/outreach/draft-1');
  });

  test('a role and a contact each start a draft, and the composer opens when it is written', async ({
    page,
  }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    await call(page, 'post', `/companies/${company.id}/contacts`, {
      name: 'Rahul Sharma',
      role: 'Lead',
    });
    await call(page, 'post', '/opportunities', {
      companyId: company.id,
      title: 'Backend Intern',
      type: 'INTERNSHIP',
    });
    let asked: Record<string, unknown> | null = null;
    await page.route('**/outreach/draft', (route) => {
      asked = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 202, json: { jobId: 'draft-job', status: 'QUEUED' } });
    });
    await page.route('**/jobs/draft-job', (route) =>
      route.fulfill({
        json: {
          jobId: 'draft-job',
          status: 'SUCCEEDED',
          progress: 100,
          progressMessage: 'Your draft is ready to read and edit.',
          resultRef: { entityType: 'Outreach', entityId: 'draft-1' },
        },
      }),
    );
    await serve(page);

    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft email' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('About the Backend Intern role.');
    await expect(dialog).toContainText('Nothing is sent.');
    await dialog.getByLabel('Who is it to?').selectOption({ label: 'Rahul Sharma, Lead' });
    await expect(dialog.getByLabel(/Have AI write the first draft/)).toBeChecked();
    await dialog.getByLabel(/Have AI write the first draft/).uncheck();
    await dialog.getByRole('button', { name: 'Write the draft' }).click();
    await expect(page).toHaveURL(/\/off-campus\/outreach\/draft-1$/, { timeout: 15_000 });
    expect(asked).toMatchObject({
      opportunityId: expect.any(String),
      contactId: expect.any(String),
      useAi: false,
    });
  });

  test('a contact’s own button starts a draft to them', async ({ page }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    await call(page, 'post', `/companies/${company.id}/contacts`, { name: 'Rahul Sharma' });
    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email to Rahul Sharma' }).click();
    await expect(page.getByLabel('Who is it to?')).toHaveValue(/.+/);
  });

  // ---- the whole path ------------------------------------------------------------

  test.describe('against the fixture model', () => {
    test.skip(
      process.env.E2E_INGESTION_STACK !== 'true',
      'Needs the worker started with the fixture settings (E2E_INGESTION_STACK=true).',
    );

    test('a company and a profile become an editable, checked draft', async ({ page }) => {
      await call(page, 'patch', '/me/profile', {
        degree: 'B.Tech',
        branch: 'CSE',
        graduationYear: 2027,
      });
      const project = await call<{ id: string }>(page, 'post', '/me/projects', {
        name: 'Ticket router',
        description: 'Routes helpdesk tickets with a small classifier.',
        stack: ['Python'],
        metrics: ['Cut triage time from 3 hours to 25 minutes'],
      });
      await call(page, 'post', '/me/skills', {
        skillName: 'Python',
        proficiency: 'ADVANCED',
        projectIds: [project.id],
      });
      const company = await call<{ id: string }>(page, 'post', '/companies', {
        name: 'Acme',
        domain: `acme-${randomUUID().slice(0, 6)}.example`,
      });
      await call(page, 'post', '/opportunities', {
        companyId: company.id,
        title: 'Backend Intern',
        type: 'INTERNSHIP',
      });
      await call(page, 'post', `/companies/${company.id}/contacts`, {
        name: 'Rahul Sharma',
        role: 'Lead',
        email: 'rahul@acme.example',
      });

      await page.goto(`/companies/${company.id}`);
      await page.getByRole('button', { name: 'Draft email' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel('Who is it to?').selectOption({ label: 'Rahul Sharma, Lead' });
      await dialog.getByRole('button', { name: 'Write the draft' }).click();
      await expect(page).toHaveURL(/\/off-campus\/outreach\//, { timeout: 60_000 });

      // The model's draft, marked as the model's, and every claim in it checks out.
      await expect(page.getByText('AI-written draft')).toBeVisible();
      const message = page.getByLabel('Message');
      await expect(message).toContainText('Hi Rahul,');
      await expect(message).toContainText(
        'Ticket router: Cut triage time from 3 hours to 25 minutes',
      );
      const checks = page.getByRole('region', { name: 'Checks' });
      await expect(checks).toContainText('Everything in this email comes from your profile');
      await expect(
        page
          .getByRole('region', { name: 'Personalization' })
          .getByText('Ticket router (used in this email)'),
      ).toBeAttached();

      // Edit it: an invented figure is flagged straight away, and the draft is no longer labelled AI.
      const original = await message.inputValue();
      await message.fill(`${original}\n\nP.S. I also led a team of 40 engineers.`);
      await expect(checks).toContainText('“40” is not a figure in your profile');
      await message.fill(original.replace('Thank you for your time.', 'Thank you.'));
      await page.getByRole('button', { name: 'Save draft' }).click();
      await expect(page.getByText('Edited by you.')).toBeVisible();
      await expect(page.getByText('AI-written draft')).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Earlier versions' })).toContainText(
        'Version 1',
      );
      await expect(page.getByRole('region', { name: 'Earlier versions' })).toContainText(
        'AI-written',
      );

      // Sending asks first, and cannot go yet.
      await page.getByRole('button', { name: 'Send email' }).click();
      await expect(
        page
          .getByRole('dialog', { name: 'Send this email?' })
          .getByRole('button', { name: 'Send', exact: true }),
      ).toBeDisabled();
      await page.keyboard.press('Escape');

      // It is in the list.
      await page.goto('/off-campus');
      await page.getByRole('tab', { name: 'outreach' }).click();
      await expect(page.getByRole('region', { name: 'Outreach' })).toContainText(
        'To Rahul Sharma · Acme',
      );
    });

    test('with AI off, the draft is plain and says so', async ({ page }) => {
      await call(page, 'patch', '/me/profile', {
        degree: 'B.Tech',
        branch: 'CSE',
        graduationYear: 2027,
      });
      const company = await call<{ id: string }>(page, 'post', '/companies', {
        name: 'Acme',
        domain: `acme-${randomUUID().slice(0, 6)}.example`,
      });
      await page.goto(`/companies/${company.id}`);
      await page.getByRole('button', { name: 'Draft an email' }).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(/Have AI write the first draft/).uncheck();
      await dialog.getByRole('button', { name: 'Write the draft' }).click();
      await expect(page).toHaveURL(/\/off-campus\/outreach\//, { timeout: 60_000 });
      await expect(page.getByText('Written from your profile, with no AI.')).toBeVisible();
      await expect(page.getByLabel('Message')).toContainText('Hello Acme team,');
      await expect(page.getByText('AI-written draft')).toHaveCount(0);
    });
  });
});
