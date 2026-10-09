import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { buildDraftContext, personalization, templateDraft } from '@coldprep/shared';
import { completeOnboarding } from './helpers';
import { SOURCE, detail } from './support/outreach-fixtures';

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

  /** Moves to another section the way a student does, through the menu where there is one. */
  async function goToSection(page: Page, name: string): Promise<void> {
    if ((page.viewportSize()?.width ?? 1440) < 1024) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.getByRole('dialog').getByRole('link', { name }).click();
    } else {
      await page.getByRole('link', { name }).first().click();
    }
  }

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

  test('will not send until an email account is connected, and says how to fix that', async ({
    page,
  }) => {
    await serve(page);
    await open(page);
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
    const sending = page.getByRole('region', { name: 'Sending' });
    await expect(sending).toContainText('Your email is not connected yet');
    await expect(sending.getByRole('link', { name: 'Open Email Accounts' })).toHaveAttribute(
      'href',
      '/settings?section=email',
    );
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

  // ---- unsaved work survives leaving the page (bug fix, 9 October) ---------------------------

  test('an email being edited is still there after going to another page and back', async ({
    page,
  }) => {
    await serve(page);
    await open(page);
    const message = page.getByLabel('Message');
    const saved = await message.inputValue();
    await message.fill(`${saved}\n\nA line I was in the middle of writing`);
    await page.getByLabel('Subject').fill('A subject I changed');

    // In-app navigation, which the browser's own leave warning never covers.
    await page.getByRole('link', { name: 'Off-Campus' }).first().click();
    await expect(page).toHaveURL(/\/off-campus$/);

    await open(page);
    await expect(page.getByLabel('Message')).toHaveValue(
      `${saved}\n\nA line I was in the middle of writing`,
    );
    await expect(page.getByLabel('Subject')).toHaveValue('A subject I changed');
    await expect(page.getByText('We kept your unsaved changes from')).toBeVisible();
    // It is still unsaved, so saving is still on offer.
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  test('can go back to the saved version, and then nothing is kept', async ({ page }) => {
    await serve(page);
    await open(page);
    const message = page.getByLabel('Message');
    const saved = await message.inputValue();
    await message.fill('something else entirely');
    await page.getByRole('link', { name: 'Off-Campus' }).first().click();
    await open(page);
    await page.getByRole('button', { name: 'Go back to the saved version' }).click();
    await expect(page.getByLabel('Message')).toHaveValue(saved);
    await expect(page.getByText('We kept your unsaved changes from')).toHaveCount(0);

    await page.getByRole('link', { name: 'Off-Campus' }).first().click();
    await open(page);
    await expect(page.getByText('We kept your unsaved changes from')).toHaveCount(0);
    await expect(page.getByLabel('Message')).toHaveValue(saved);
  });

  test('edits made on an older version are not put on a newer one', async ({ page }) => {
    await serve(page);
    await open(page);
    const saved = await page.getByLabel('Message').inputValue();
    await page.evaluate(() =>
      window.localStorage.setItem(
        'coldprep:unsaved:email:draft-1',
        JSON.stringify({
          at: Date.now(),
          value: { subject: 'Old', body: 'Written on version 99', version: 99 },
        }),
      ),
    );
    await page.reload();
    await expect(page.getByLabel('Message')).toHaveValue(saved);
    await expect(page.getByText('We kept your unsaved changes from')).toHaveCount(0);
  });

  test('still works when the browser will not keep anything', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new Error('storage is blocked');
        },
      });
    });
    await serve(page);
    await open(page);
    await page.getByLabel('Message').fill('typing with storage off');
    await expect(page.getByLabel('Message')).toHaveValue('typing with storage off');
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });

  test('the Draft an email dialog keeps what was typed when it is closed or left', async ({
    page,
  }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('Who is it to?').selectOption({ label: 'Someone new...' });
    await dialog.getByLabel('Their name').fill('Priya Nair');
    await dialog.getByLabel('Their email address').fill('priya@acme.example');
    await dialog.getByLabel('What should it focus on? (optional)').fill('Ask for a short call.');

    // Closed by accident, then opened again.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Their name')).toHaveValue('Priya Nair');
    await expect(dialog.getByLabel('Their email address')).toHaveValue('priya@acme.example');
    await expect(dialog.getByLabel('What should it focus on? (optional)')).toHaveValue(
      'Ask for a short call.',
    );

    // Left for another page, and back.
    await page.keyboard.press('Escape');
    await page.goto('/companies');
    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    await expect(page.getByRole('dialog').getByLabel('Their name')).toHaveValue('Priya Nair');
  });

  test('a half-written email survives going to another section and back, and says so', async ({
    page,
  }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    await page
      .getByRole('dialog')
      .getByLabel('What should it focus on? (optional)')
      .fill('I want a 6 month internship from January.');
    await page.keyboard.press('Escape');

    // Moving between sections of the app, without reloading it.
    await goToSection(page, 'On-Campus');
    await expect(page).toHaveURL(/\/on-campus/);
    await goToSection(page, 'Companies');
    await page.getByRole('link', { name: 'Acme' }).first().click();

    await expect(
      page.getByText('You started an email here and have not written it yet'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Continue it' }).click();
    await expect(
      page.getByRole('dialog').getByLabel('What should it focus on? (optional)'),
    ).toHaveValue('I want a 6 month internship from January.');
  });

  test('what was typed is kept whichever button on the company opened the dialog', async ({
    page,
  }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    await call(page, 'post', '/opportunities', {
      companyId: company.id,
      title: 'Backend intern',
      type: 'INTERNSHIP',
    });
    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    await page
      .getByRole('dialog')
      .getByLabel('What should it focus on? (optional)')
      .fill('Mention my resume.');
    await page.keyboard.press('Escape');

    // The same company, opened from the button on the role instead of the one at the top.
    await page
      .getByRole('button', { name: /Draft an email/ })
      .last()
      .click();
    await expect(
      page.getByRole('dialog').getByLabel('What should it focus on? (optional)'),
    ).toHaveValue('Mention my resume.');
  });

  test('the company page lists the emails written to it', async ({ page }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    const apiOrigin = new URL(API).origin;
    const row = (id: string, subject: string, companyId: string) => ({
      id,
      status: 'DRAFT',
      subject,
      updatedAt: new Date().toISOString(),
      sentAt: null,
      isDemo: false,
      company: { id: companyId, name: 'Acme', logoUrl: null },
      contact: null,
      opportunity: null,
      draft: { version: 1, isAiGenerated: true, editedByUserAt: null },
    });
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === '/outreach',
      (route) =>
        route.fulfill({
          json: [
            row('draft-1', 'Interested in Acme', company.id),
            row('draft-2', 'Somebody else', 'other-company'),
          ],
        }),
    );
    await page.goto(`/companies/${company.id}`);
    const emails = page.getByRole('region', { name: 'Emails' });
    await expect(emails.getByRole('link', { name: 'Interested in Acme' })).toBeVisible();
    await expect(emails.getByText('Somebody else')).toHaveCount(0);
  });

  test('a note typed for a new version is kept when the dialog is closed or the page left', async ({
    page,
  }) => {
    await serve(page);
    await open(page);
    await page.getByRole('button', { name: 'Write again' }).first().click();
    await page
      .getByRole('dialog')
      .getByLabel('What should it focus on? (optional)')
      .fill('I want 6 month internship from jan to june.');
    await page.keyboard.press('Escape');

    await page.getByRole('link', { name: 'Off-Campus' }).first().click();
    await open(page);
    await page.getByRole('button', { name: 'Write again' }).first().click();
    await expect(
      page.getByRole('dialog').getByLabel('What should it focus on? (optional)'),
    ).toHaveValue('I want 6 month internship from jan to june.');
  });

  test('the dialog starts clean when nothing was typed', async ({ page }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('Who is it to?')).toHaveValue('');
    await expect(dialog.getByLabel('What should it focus on? (optional)')).toHaveValue('');
    await expect(dialog.getByLabel(/Have AI write the first draft/)).toBeChecked();
  });

  test('asks who it is to, with their address, and what to focus on', async ({ page }) => {
    const company = await call<{ id: string }>(page, 'post', '/companies', { name: 'Acme' });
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
          resultRef: { entityType: 'Outreach', entityId: 'draft-1' },
        },
      }),
    );
    await serve(page);

    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Draft an email' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Who is it to?').selectOption({ label: 'Someone new...' });

    // It will not go on without a name and an address.
    await dialog.getByRole('button', { name: 'Write the draft' }).click();
    await expect(dialog).toContainText('Add their name, so the email can greet them.');
    await dialog.getByLabel('Their name').fill('Priya Nair');
    await dialog.getByLabel('Their email address').fill('not-an-address');
    await dialog.getByRole('button', { name: 'Write the draft' }).click();
    await expect(dialog).toContainText('Add their email address, like name@company.com.');

    await dialog.getByLabel('Their email address').fill('priya@acme.example');
    await dialog.getByLabel('What they do there (optional)').fill('Engineering Manager');
    await dialog
      .getByLabel('What should it focus on? (optional)')
      .fill('I want a summer internship. Keep it short.');
    await dialog.getByRole('button', { name: 'Write the draft' }).click();
    await expect(page).toHaveURL(/\/off-campus\/outreach\/draft-1$/, { timeout: 15_000 });

    // She is now a contact at the company, and the draft was asked for with her and the note.
    const listed = await page.request.get(`${API}/contacts`);
    const contacts = (await listed.json()) as { id: string; name: string; email: string }[];
    const priya = contacts.find((c) => c.name === 'Priya Nair');
    expect(priya?.email).toBe('priya@acme.example');
    expect(asked).toMatchObject({
      contactId: priya?.id,
      useAi: true,
      guidance: 'I want a summer internship. Keep it short.',
    });
  });

  test('Write again asks what to change, and keeps the last note to edit', async ({ page }) => {
    let asked: Record<string, unknown> | null = null;
    await page.route('**/outreach/draft', (route) => {
      asked = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 202, json: { jobId: 'again-job', status: 'QUEUED' } });
    });
    await page.route('**/jobs/again-job', (route) =>
      route.fulfill({
        json: { jobId: 'again-job', status: 'SUCCEEDED', progress: 100, progressMessage: 'Done.' },
      }),
    );
    await serve(page, detail({ guidance: 'Keep it short.' }));
    await open(page);
    await page.getByRole('button', { name: 'Write again' }).click();
    const dialog = page.getByRole('dialog', { name: 'Write a new version' });
    const note = dialog.getByLabel('What should it focus on? (optional)');
    await expect(note).toHaveValue('Keep it short.');
    await note.fill('Ask for a 15-minute call, and say I am free from June.');
    await dialog.getByRole('button', { name: 'Write it again' }).click();
    await expect.poll(() => asked).not.toBeNull();
    expect(asked).toEqual({
      outreachId: 'draft-1',
      useAi: true,
      guidance: 'Ask for a 15-minute call, and say I am free from June.',
    });
  });

  test('can be given a recipient and their address right here', async ({ page }) => {
    const team = detail({ contact: null, recipientHasEmail: false });
    await serve(page, team);
    let contact: Record<string, unknown> | null = null;
    let recipient: Record<string, unknown> | null = null;
    await page.route('**/companies/*/contacts', (route) => {
      contact = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ status: 201, json: { id: 'new-contact' } });
    });
    await page.route('**/outreach/draft-1/recipient', (route) => {
      recipient = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ json: {} });
    });
    await open(page);
    const panel = page.getByRole('region', { name: 'Recipient' });
    await expect(panel).toContainText('has no email address to send to');
    await panel.getByRole('button', { name: 'Add who it is to' }).click();
    await panel.getByRole('button', { name: 'Add and use' }).click();
    await expect(panel).toContainText('Add their name, so the email can greet them.');
    await panel.getByLabel('Their name').fill('Priya Nair');
    await panel.getByLabel('Their email address').fill('priya@xyz.ai');
    await panel.getByRole('button', { name: 'Add and use' }).click();
    await expect.poll(() => recipient).not.toBeNull();
    expect(contact).toEqual({ name: 'Priya Nair', email: 'priya@xyz.ai' });
    expect(recipient).toEqual({ contactId: 'new-contact' });
  });

  test('a contact with no address can be given one', async ({ page }) => {
    const priya = { id: 't2', name: 'Priya Nair', role: null, email: null };
    await serve(page, detail({ contact: priya, recipientHasEmail: false }));
    let put: Record<string, unknown> | null = null;
    await page.route('**/contacts/t2', (route) => {
      put = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ json: {} });
    });
    await open(page);
    const panel = page.getByRole('region', { name: 'Recipient' });
    await expect(panel).toContainText('There is no email address for Priya Nair yet.');
    await panel.getByLabel('Their email address').fill('nope');
    await panel.getByRole('button', { name: 'Save address' }).click();
    await expect(panel).toContainText('Add their email address, like name@company.com.');
    await panel.getByLabel('Their email address').fill('priya@xyz.ai');
    await panel.getByRole('button', { name: 'Save address' }).click();
    await expect.poll(() => put).not.toBeNull();
    expect(put).toEqual({ name: 'Priya Nair', email: 'priya@xyz.ai' });
  });

  // ---- attachments ------------------------------------------------------------------

  const RESUME = {
    id: 'r1',
    label: 'Asha Resume',
    fileName: 'Asha Resume.pdf',
    sizeBytes: 150_000,
    isPrimary: true,
  };
  const FILE = {
    id: 'a1',
    kind: 'FILE' as const,
    fileName: 'Portfolio.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 2048,
  };

  /** A composer whose attachments change as the student adds and removes them. */
  async function serveAttachable(
    page: Page,
    start: { attachments?: unknown[]; resumes?: unknown[] },
  ) {
    const state = { attachments: start.attachments ?? [], resumes: start.resumes ?? [RESUME] };
    const calls: { method: string; url: string; type?: string; body?: unknown }[] = [];
    const apiOrigin = new URL(API).origin;
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname === '/outreach/draft-1',
      (route) => route.fulfill({ json: detail({ ...state }) }),
    );
    await page.route(
      (url) => url.origin === apiOrigin && url.pathname.startsWith('/outreach/draft-1/attachments'),
      (route) => {
        const request = route.request();
        calls.push({
          method: request.method(),
          url: new URL(request.url()).pathname,
          type: request.headers()['content-type'],
          body: request.postData()?.includes('Portfolio.pdf')
            ? 'Portfolio.pdf'
            : request.postDataJSON?.(),
        });
        return route.fulfill({ status: 201, json: [] });
      },
    );
    return { state, calls };
  }

  test('says nothing is attached, and offers the resume and a file', async ({ page }) => {
    await serveAttachable(page, {});
    await open(page);
    const section = page.getByRole('region', { name: 'Attachments' });
    await expect(section).toContainText('Nothing is attached.');
    await expect(section.getByRole('button', { name: 'Attach resume' })).toBeEnabled();
    await expect(section.getByRole('button', { name: 'Attach a file' })).toBeEnabled();
    await expect(section).toContainText('Up to 3 files, 10.0 MB in total.');
    await expect(section).toContainText('PDF, Word (.docx), PNG or JPEG');
  });

  test('the resume attaches with one click, and names which one', async ({ page }) => {
    const { state, calls } = await serveAttachable(page, {});
    await open(page);
    state.attachments = [
      { ...FILE, id: 'a2', kind: 'RESUME', fileName: 'Asha Resume.pdf', sizeBytes: 150_000 },
    ];
    await page.getByRole('button', { name: 'Attach resume' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: '/outreach/draft-1/attachments/resume',
      body: { resumeId: 'r1' },
    });
    const section = page.getByRole('region', { name: 'Attachments' });
    await expect(section).toContainText('Asha Resume.pdf');
    await expect(section).toContainText('146 KB · your resume');
  });

  test('a file from the computer goes up, and shows in the list', async ({ page }) => {
    const { state, calls } = await serveAttachable(page, {});
    await open(page);
    state.attachments = [FILE];
    await page.getByLabel('Choose a file to attach').setInputFiles({
      name: 'Portfolio.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 portfolio'),
    });
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.url).toBe('/outreach/draft-1/attachments');
    expect(calls[0]?.type).toMatch(/^multipart\/form-data; boundary=/);
    expect(calls[0]?.body).toBe('Portfolio.pdf');
    await expect(page.getByRole('region', { name: 'Attachments' })).toContainText(
      'Portfolio.pdf2 KB',
    );
  });

  test('says why a file was refused, in the words the server gave', async ({ page }) => {
    await serveAttachable(page, {});
    await page.route('**/outreach/draft-1/attachments', (route) =>
      route.fulfill({
        status: 400,
        json: {
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          message: 'That kind of file cannot be attached. Use PDF, Word (.docx), PNG or JPEG.',
          correlationId: 'c',
          timestamp: '2026-10-08T00:00:00.000Z',
        },
      }),
    );
    await open(page);
    await page.getByLabel('Choose a file to attach').setInputFiles({
      name: 'setup.exe',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('MZ not a document'),
    });
    await expect(
      page.getByRole('region', { name: 'Attachments' }).getByRole('alert'),
    ).toContainText('That kind of file cannot be attached.');
  });

  test('a file over the limit is refused before it is sent anywhere', async ({ page }) => {
    const { calls } = await serveAttachable(page, {});
    await open(page);
    await page.getByLabel('Choose a file to attach').setInputFiles({
      name: 'huge.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(11 * 1024 * 1024, 0x20),
    });
    await expect(
      page.getByRole('region', { name: 'Attachments' }).getByRole('alert'),
    ).toContainText('That file is 11.0 MB.');
    expect(calls).toHaveLength(0);
  });

  test('a file can be taken off again', async ({ page }) => {
    const { calls } = await serveAttachable(page, { attachments: [FILE] });
    await open(page);
    await page.getByRole('button', { name: 'Remove Portfolio.pdf' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).toMatchObject({ method: 'DELETE', url: '/outreach/draft-1/attachments/a1' });
  });

  test('stops at three files, and says so', async ({ page }) => {
    const three = ['A.pdf', 'B.pdf', 'C.pdf'].map((fileName, i) => ({
      ...FILE,
      id: `f${i}`,
      fileName,
    }));
    await serveAttachable(page, { attachments: three });
    await open(page);
    const section = page.getByRole('region', { name: 'Attachments' });
    await expect(section.getByRole('button', { name: 'Attach resume' })).toBeDisabled();
    await expect(section.getByRole('button', { name: 'Attach a file' })).toBeDisabled();
  });

  test('with no resume uploaded, points to the profile instead', async ({ page }) => {
    await serveAttachable(page, { resumes: [] });
    await open(page);
    const section = page.getByRole('region', { name: 'Attachments' });
    await expect(section).toContainText('No resume uploaded yet.');
    await expect(section.getByRole('link', { name: 'Add one in your profile' })).toHaveAttribute(
      'href',
      '/profile',
    );
    await expect(section.getByRole('button', { name: 'Attach resume' })).toHaveCount(0);
  });

  test('chooses between resumes when there is more than one', async ({ page }) => {
    const { calls } = await serveAttachable(page, {
      resumes: [RESUME, { ...RESUME, id: 'r2', label: 'Data roles', isPrimary: false }],
    });
    await open(page);
    await page.getByLabel('Which resume').selectOption({ label: 'Data roles' });
    await page.getByRole('button', { name: 'Attach resume' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.body).toEqual({ resumeId: 'r2' });
  });

  test('a sent email shows what went with it, and cannot be changed', async ({ page }) => {
    await serveAttachable(page, { attachments: [FILE] });
    await page.route(
      (url) => url.pathname === '/outreach/draft-1' && url.origin === new URL(API).origin,
      (route) =>
        route.fulfill({
          json: detail({ status: 'SENT', sentAt: '2026-10-08T10:00:00.000Z', attachments: [FILE] }),
        }),
    );
    await open(page);
    const section = page.getByRole('region', { name: 'Attachments' });
    await expect(section).toContainText('Portfolio.pdf');
    await expect(section.getByRole('button')).toHaveCount(0);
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

      // A real file goes up to storage and comes back in the list, and can be taken off again.
      await page.getByLabel('Choose a file to attach').setInputFiles({
        name: 'Certificate.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4 certificate'),
      });
      const attachments = page.getByRole('region', { name: 'Attachments' });
      await expect(attachments).toContainText('Certificate.pdf');
      await page.getByRole('button', { name: 'Remove Certificate.pdf' }).click();
      await expect(attachments).toContainText('Nothing is attached.');

      // With no email connected there is nothing to send from, and it says so.
      await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
      await expect(page.getByRole('region', { name: 'Sending' })).toContainText(
        'not connected yet',
      );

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
