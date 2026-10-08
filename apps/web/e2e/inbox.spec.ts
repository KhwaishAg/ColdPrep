import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = new URL(process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000').origin;

/**
 * Step 4.2 through the UI (FR-033 to FR-035, UI 22).
 *
 * Reading a real inbox needs a real provider, so these serve the screens what the API would
 * answer and check what the student sees and what the screen asks of the API: nothing is
 * confirmed until Confirm is pressed, an unclear reply is never settled for the student,
 * and what a sender wrote is shown as text and never run. The reading itself is tested
 * against fake mailboxes in the API suite.
 */
test.describe('the Placement Inbox', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Inbox Student');
    await page.getByLabel('Email').fill(`e2e-inbox-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  const apiRoute = (page: Page, path: string, handler: Parameters<Page['route']>[1]) =>
    page.route((url) => url.origin === API && url.pathname === path, handler);

  const status = (over: Record<string, unknown> = {}) => ({
    canRead: true,
    account: {
      id: 'acct-1',
      provider: 'GOOGLE',
      accountEmail: 'asha@example.com',
      lastSyncedAt: '2026-10-08T10:00:00.000Z',
      lastError: null,
      lastErrorAt: null,
    },
    sendAccount: { provider: 'GOOGLE', accountEmail: 'asha@example.com', status: 'CONNECTED' },
    expired: null,
    pending: 2,
    ...over,
  });

  const suggestion = (over: Record<string, unknown> = {}) => ({
    id: 's1',
    classification: 'INTERVIEW',
    status: 'PENDING',
    ambiguous: false,
    confidence: 0.85,
    ...over,
  });

  const row = (over: Record<string, unknown> = {}) => ({
    id: 'm1',
    providerThreadId: 't1',
    subject: 'Interview invitation',
    fromEmail: 'priya@xyz.ai',
    fromName: 'Priya Nair',
    bodyPreview: 'We would like to schedule a call with the team next week.',
    sentAt: '2026-10-08T09:24:00.000Z',
    matchedBy: 'THREAD',
    isDemo: false,
    company: { id: 'c1', name: 'XYZ AI' },
    application: { id: 'a1', title: 'ML Engineering Intern' },
    suggestion: suggestion(),
    ...over,
  });

  const list = (threads: unknown[], over: Record<string, unknown> = {}) => ({
    tab: 'all',
    counts: { all: threads.length, replies: threads.length, interviews: 1, followups: 0 },
    threads,
    ...over,
  });

  async function serveInbox(page: Page, threads: unknown[], st = status()) {
    const asked: string[] = [];
    await apiRoute(page, '/inbox/status', (r) => r.fulfill({ json: st }));
    await apiRoute(page, '/inbox', (r) => {
      const tab = new URL(r.request().url()).searchParams.get('tab') ?? 'all';
      asked.push(tab);
      return r.fulfill({
        json: list(tab === 'followups' ? [] : threads, { tab }),
      });
    });
    return asked;
  }

  // ---- the inbox ---------------------------------------------------------------------------

  test('is in the navigation, and opens on what has come in', async ({ page }, testInfo) => {
    await serveInbox(page, [row()]);
    if (testInfo.project.name === 'desktop') {
      await page.goto('/dashboard');
      await page.getByRole('link', { name: 'Inbox' }).first().click();
    } else {
      // Below the desktop width the menu is a sheet; shell.spec covers every route in it.
      await page.goto('/inbox');
    }
    await expect(page).toHaveURL(/\/inbox$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Placement Inbox');
    await expect(
      page.getByText('2 replies are waiting for you to decide what it means.'),
    ).toBeVisible();
    const first = page.getByRole('link', { name: /XYZ AI · Interview invitation/ });
    await expect(first).toBeVisible();
    await expect(page.getByText('We would like to schedule a call with the team')).toBeVisible();
    await expect(page.getByText('ML Engineering Intern')).toBeVisible();
    await expect(page.getByText('Interview', { exact: true }).first()).toBeVisible();
  });

  test('says when reading is off, what it would allow, and asks for the read-only permission', async ({
    page,
  }) => {
    await serveInbox(page, [], status({ canRead: false, account: null, pending: 0 }));
    let asked: Record<string, unknown> | null = null;
    await apiRoute(page, '/integrations/google/connect', (r) => {
      asked = r.request().postDataJSON() as Record<string, unknown>;
      return r.fulfill({
        status: 201,
        json: { authUrl: 'http://localhost:3000/inbox?connected=1' },
      });
    });
    await page.goto('/inbox');
    const panel = page.getByRole('region', { name: 'Reading replies is off' });
    await expect(panel).toContainText('ColdPrep is not reading your replies yet.');
    await expect(panel).toContainText('read-only');
    await expect(panel).toContainText('you confirm every change it suggests');
    await panel.getByRole('button', { name: 'Allow reading replies' }).click();
    await expect.poll(() => asked).not.toBeNull();
    expect(asked).toEqual({ capability: 'MAIL_READ' });
    // Nothing to check now while it is off.
    await expect(page.getByRole('button', { name: 'Check now' })).toHaveCount(0);
  });

  test('with no mail connected at all, points to Settings', async ({ page }) => {
    await serveInbox(
      page,
      [],
      status({ canRead: false, account: null, sendAccount: null, pending: 0 }),
    );
    await page.goto('/inbox');
    await expect(
      page.getByRole('link', { name: 'Connect Gmail or Outlook in Settings first' }),
    ).toHaveAttribute('href', '/settings?section=email');
  });

  test('a permission that was taken away asks for a reconnect, in the words it was given', async ({
    page,
  }) => {
    await serveInbox(
      page,
      [],
      status({
        canRead: false,
        account: null,
        pending: 0,
        expired: {
          provider: 'GOOGLE',
          accountEmail: 'asha@example.com',
          lastError: 'Google no longer lets ColdPrep read your replies. Reconnect it in Settings.',
        },
      }),
    );
    await page.goto('/inbox');
    const panel = page.getByRole('region', { name: 'Reading replies is off' });
    await expect(panel).toContainText('ColdPrep can no longer read your replies.');
    await expect(panel).toContainText('Google no longer lets ColdPrep read your replies.');
    await expect(panel.getByRole('button', { name: 'Reconnect' })).toBeVisible();
  });

  test('shows when it last looked, and the last failure if there was one', async ({ page }) => {
    await serveInbox(
      page,
      [row()],
      status({
        account: {
          ...status().account,
          lastError: 'Google had a problem on its side. ColdPrep will check your inbox again.',
        },
      }),
    );
    await page.goto('/inbox');
    await expect(page.getByText('Reading replies for asha@example.com.')).toBeVisible();
    await expect(page.getByText('Last checked')).toBeVisible();
    await expect(
      page.getByRole('alert').filter({ hasText: 'had a problem on its side' }),
    ).toBeVisible();
  });

  test('an unclear reply says so in words and with an icon, not by colour alone', async ({
    page,
  }) => {
    await serveInbox(page, [
      row({
        suggestion: suggestion({ ambiguous: true, confidence: 0.4, classification: 'REJECTED' }),
      }),
    ]);
    await page.goto('/inbox');
    await expect(page.getByText('Needs your decision')).toBeVisible();
    await expect(page.getByText('To decide', { exact: true })).toBeVisible();
  });

  test('has a tab for each part, with counts, and asks the server for the one chosen', async ({
    page,
  }) => {
    const asked = await serveInbox(page, [row()]);
    await page.goto('/inbox');
    await expect(page.getByRole('tab', { name: /All/ })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('tab', { name: /Interviews/ }).click();
    await expect.poll(() => asked.includes('interviews')).toBe(true);
    await page.getByRole('tab', { name: /Follow-ups/ }).click();
    await expect(page.getByText('No follow-ups waiting.')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Follow-ups/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('an empty inbox says what it is for', async ({ page }) => {
    await serveInbox(page, []);
    await page.goto('/inbox');
    await expect(page.getByText('No replies yet.')).toBeVisible();
    await expect(page.getByText('Nothing changes until you confirm it.').last()).toBeVisible();
  });

  test('checking now queues a look, follows it, and refreshes what is shown', async ({ page }) => {
    let calls = 0;
    await apiRoute(page, '/inbox/status', (r) => r.fulfill({ json: status() }));
    await apiRoute(page, '/inbox', (r) => {
      calls += 1;
      return r.fulfill({
        json: list(calls > 1 ? [row(), row({ id: 'm2', subject: 'OA instructions' })] : [row()]),
      });
    });
    await apiRoute(page, '/inbox/sync', (r) =>
      r.fulfill({ status: 202, json: { jobId: 'sync-job', status: 'QUEUED' } }),
    );
    await apiRoute(page, '/jobs/sync-job', (r) =>
      r.fulfill({
        json: {
          jobId: 'sync-job',
          status: 'SUCCEEDED',
          progress: 100,
          progressMessage: 'Found 1 new reply.',
        },
      }),
    );
    await page.goto('/inbox');
    await expect(page.getByRole('link', { name: /OA instructions/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText('Found 1 new reply.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: /OA instructions/ })).toBeVisible();
  });

  test('a failed look says why', async ({ page }) => {
    await serveInbox(page, [row()]);
    await apiRoute(page, '/inbox/sync', (r) =>
      r.fulfill({ status: 202, json: { jobId: 'sync-job', status: 'QUEUED' } }),
    );
    await apiRoute(page, '/jobs/sync-job', (r) =>
      r.fulfill({
        json: {
          jobId: 'sync-job',
          status: 'FAILED',
          progress: 0,
          failureReason:
            'Google no longer lets ColdPrep read your replies. Reconnect it in Settings.',
        },
      }),
    );
    await page.goto('/inbox');
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect(page.getByText('no longer lets ColdPrep read your replies').first()).toBeVisible({
      timeout: 15_000,
    });
  });

  // ---- one conversation --------------------------------------------------------------------

  const thread = (over: Record<string, unknown> = {}) => ({
    id: 'm1',
    subject: 'Interview invitation',
    company: { id: 'c1', name: 'XYZ AI' },
    application: { id: 'a1', title: 'ML Engineering Intern', stage: 'CONTACTED' },
    candidates: [],
    suggestion: {
      ...suggestion(),
      messageId: 'm1',
      rationale: 'The reply is about setting up an interview or a call.',
      evidence: 'schedule a call',
      suggestedStage: 'TECHNICAL_INTERVIEW',
      modelVersion: 'rules@1',
      promptVersion: null,
    },
    messages: [
      {
        id: 'o1',
        direction: 'OUTBOUND',
        subject: 'ML Engineering Intern at XYZ AI',
        fromEmail: 'asha@example.com',
        fromName: null,
        toEmails: ['priya@xyz.ai'],
        bodyText: 'Hi Priya,\n\nI built DriftWatch.\n\nBest,\nAsha',
        sentAt: '2026-10-07T09:00:00.000Z',
        matchedBy: 'THREAD',
        isDemo: false,
      },
      {
        id: 'm1',
        direction: 'INBOUND',
        subject: 'Re: ML Engineering Intern at XYZ AI',
        fromEmail: 'priya@xyz.ai',
        fromName: 'Priya Nair',
        toEmails: ['asha@example.com'],
        bodyText:
          'Thanks Asha. We would like to schedule a call next week.\n<script>window.hacked = true</script>',
        sentAt: '2026-10-08T09:24:00.000Z',
        matchedBy: 'THREAD',
        isDemo: false,
      },
    ],
    ...over,
  });

  async function serveThread(page: Page, data: unknown) {
    const calls: { path: string; body: unknown }[] = [];
    await apiRoute(page, '/inbox/messages/m1', (r) => r.fulfill({ json: data }));
    for (const action of ['confirm', 'ignore']) {
      await apiRoute(page, `/inbox/suggestions/s1/${action}`, (r) => {
        calls.push({ path: action, body: r.request().postDataJSON() ?? null });
        return r.fulfill({
          json:
            action === 'confirm' ? { moved: 'TECHNICAL_INTERVIEW', stageNote: null } : { ok: true },
        });
      });
    }
    return calls;
  }

  test('shows the thread in order, as text, with the application and the suggestion beside it', async ({
    page,
  }) => {
    await serveThread(page, thread());
    await page.goto('/inbox/m1');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Interview invitation');
    const conversation = page.getByRole('region', { name: 'Conversation' });
    await expect(conversation.getByText('You', { exact: true })).toBeVisible();
    await expect(conversation.getByText('Priya Nair')).toBeVisible();
    // What a sender wrote is text, never markup that runs.
    await expect(conversation).toContainText('<script>window.hacked = true</script>');
    expect(
      await page.evaluate(() => (window as unknown as { hacked?: boolean }).hacked),
    ).toBeUndefined();

    const app = page.getByRole('region', { name: 'Application' });
    await expect(app).toContainText('XYZ AI — ML Engineering Intern');
    await expect(app.getByRole('link')).toHaveAttribute('href', '/applications/a1');

    const panel = page.getByRole('region', { name: 'Suggested status' });
    await expect(panel).toContainText('Interview');
    await expect(panel).toContainText('Confidence: High');
    await expect(panel).toContainText('The reply is about setting up an interview or a call.');
    await expect(panel).toContainText('“schedule a call”');
    await expect(panel).toContainText('Read by plain rules, with no AI.');
  });

  test('Confirm applies the suggested stage and says what moved', async ({ page }) => {
    const calls = await serveThread(page, thread());
    await page.goto('/inbox/m1');
    const panel = page.getByRole('region', { name: 'Suggested status' });
    await expect(panel.getByLabel('What should happen to the application?')).toHaveValue(
      'TECHNICAL_INTERVIEW',
    );
    await panel.getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]).toEqual({ path: 'confirm', body: { stage: 'TECHNICAL_INTERVIEW' } });
    await expect(page.getByText('Moved to technical interview')).toBeVisible();
  });

  test('can be recorded as only a reply, with no change to the stage', async ({ page }) => {
    const calls = await serveThread(page, thread());
    await page.goto('/inbox/m1');
    const panel = page.getByRole('region', { name: 'Suggested status' });
    await panel.getByLabel('What should happen to the application?').selectOption('RECORD');
    await panel.getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.body).toEqual({ recordOnly: true });
  });

  test('Ignore changes nothing and says so', async ({ page }) => {
    const calls = await serveThread(page, thread());
    await page.goto('/inbox/m1');
    await page
      .getByRole('region', { name: 'Suggested status' })
      .getByRole('button', { name: 'Ignore' })
      .click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.path).toBe('ignore');
    await expect(page.getByText('Ignored. Nothing was changed.')).toBeVisible();
  });

  test('an unclear reply is not settled for the student: nothing is chosen until they choose', async ({
    page,
  }) => {
    const calls = await serveThread(
      page,
      thread({
        suggestion: {
          ...thread().suggestion,
          classification: 'REJECTED',
          ambiguous: true,
          confidence: 0.4,
          suggestedStage: null,
          rationale:
            'It says both “not moving forward” and “schedule a call”, so this needs your read.',
        },
      }),
    );
    await page.goto('/inbox/m1');
    const panel = page.getByRole('region', { name: 'Suggested status' });
    await expect(panel).toContainText('Needs your decision');
    await expect(panel).toContainText('Confidence: Low');
    await expect(panel.getByLabel('What is this?')).toHaveValue('');
    await expect(panel.getByRole('button', { name: 'Confirm' })).toBeDisabled();
    await panel.getByLabel('What is this?').selectOption('HR_INTERVIEW');
    await expect(panel.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    await panel.getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.body).toEqual({ stage: 'HR_INTERVIEW' });
  });

  test('a reply that fits no application asks which one before it can move anything', async ({
    page,
  }) => {
    const calls = await serveThread(
      page,
      thread({
        application: null,
        candidates: [
          { id: 'a1', title: 'ML Engineering Intern', stage: 'CONTACTED' },
          { id: 'a2', title: 'Data Intern', stage: 'APPLIED' },
        ],
      }),
    );
    await page.goto('/inbox/m1');
    const panel = page.getByRole('region', { name: 'Suggested status' });
    await expect(page.getByRole('region', { name: 'Application' })).toContainText(
      'not tied to one application yet',
    );
    // Without an application, only recording the reply is on offer.
    await expect(
      panel.getByLabel('What should happen to the application?').locator('option'),
    ).toHaveCount(1);
    await panel.getByLabel('Which application is this about?').selectOption('a2');
    await expect(
      panel.getByLabel('What should happen to the application?').locator('option'),
    ).not.toHaveCount(1);
    await panel.getByRole('button', { name: 'Confirm' }).click();
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0]?.body).toEqual({ stage: 'TECHNICAL_INTERVIEW', applicationId: 'a2' });
  });

  test('shows the server’s reason when a confirmation is refused', async ({ page }) => {
    await serveThread(page, thread());
    await apiRoute(page, '/inbox/suggestions/s1/confirm', (r) =>
      r.fulfill({
        status: 409,
        json: {
          statusCode: 409,
          code: 'CONFLICT',
          message: 'That suggestion has already been dealt with.',
          correlationId: 'c',
          timestamp: '2026-10-08T00:00:00.000Z',
        },
      }),
    );
    await page.goto('/inbox/m1');
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'already been dealt with' }),
    ).toBeVisible();
  });

  test('a decided suggestion shows what happened and offers nothing more', async ({ page }) => {
    await serveThread(
      page,
      thread({ suggestion: { ...thread().suggestion, status: 'CONFIRMED' } }),
    );
    await page.goto('/inbox/m1');
    const panel = page.getByRole('region', { name: 'Suggested status' });
    await expect(panel).toContainText('You confirmed this.');
    await expect(panel.getByRole('button')).toHaveCount(0);
  });

  test('marks a reading that had AI help, and only then', async ({ page }) => {
    await serveThread(
      page,
      thread({ suggestion: { ...thread().suggestion, modelVersion: 'gemini-flash' } }),
    );
    await page.goto('/inbox/m1');
    const panel = page.getByRole('region', { name: 'Suggested status' });
    await expect(panel).toContainText('AI-assisted reading');
    await expect(panel).not.toContainText('Read by plain rules');
  });

  test('says plainly when the message is gone', async ({ page }) => {
    await apiRoute(page, '/inbox/messages/m1', (r) =>
      r.fulfill({
        status: 404,
        json: {
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'That message is not here.',
          correlationId: 'c',
          timestamp: '2026-10-08T00:00:00.000Z',
        },
      }),
    );
    await page.goto('/inbox/m1');
    await expect(page.getByText('That message is not here.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Placement Inbox' })).toBeVisible();
  });

  // ---- an application's emails (FR-035) -----------------------------------------------------

  test('an application’s Emails tab lists what was sent and what came back, oldest first', async ({
    page,
  }) => {
    const company = await (
      await page.request.post(`${API}/companies`, {
        data: { name: 'XYZ AI', domain: `xyz-${randomUUID().slice(0, 6)}.example` },
      })
    ).json();
    const opp = await (
      await page.request.post(`${API}/opportunities`, {
        data: { companyId: company.id, title: 'ML Engineering Intern', type: 'INTERNSHIP' },
      })
    ).json();
    const application = await (
      await page.request.post(`${API}/applications`, {
        data: { opportunityId: opp.id, channel: 'OFF_CAMPUS' },
      })
    ).json();
    await apiRoute(page, `/inbox/applications/${application.id}/emails`, (r) =>
      r.fulfill({
        json: [
          {
            id: 'o1',
            direction: 'OUTBOUND',
            providerThreadId: 't1',
            subject: 'ML Engineering Intern at XYZ AI',
            fromEmail: 'asha@example.com',
            fromName: null,
            toEmails: ['priya@xyz.ai'],
            bodyText: 'Hi Priya, I built DriftWatch.',
            sentAt: '2026-10-07T09:00:00.000Z',
            isDemo: false,
            suggestion: null,
          },
          {
            id: 'm1',
            direction: 'INBOUND',
            providerThreadId: 't1',
            subject: 'Re: ML Engineering Intern at XYZ AI',
            fromEmail: 'priya@xyz.ai',
            fromName: 'Priya Nair',
            toEmails: ['asha@example.com'],
            bodyText: 'We would like to schedule a call.',
            sentAt: '2026-10-08T09:24:00.000Z',
            isDemo: false,
            suggestion: {
              id: 's1',
              classification: 'INTERVIEW',
              status: 'PENDING',
              ambiguous: false,
            },
          },
        ],
      }),
    );
    await page.goto(`/applications/${application.id}`);
    await page.getByRole('tab', { name: 'emails' }).click();
    const emails = page.getByRole('region', { name: 'Emails' });
    await expect(emails).toContainText('To priya@xyz.ai');
    await expect(emails).toContainText('From Priya Nair');
    await expect(emails.getByRole('link', { name: 'Open the conversation' })).toHaveAttribute(
      'href',
      '/inbox/m1',
    );
    await expect(emails.getByText('Interview')).toBeVisible();
    const text = await emails.innerText();
    expect(text.indexOf('To priya@xyz.ai')).toBeLessThan(text.indexOf('From Priya Nair'));
  });

  test('an application with no emails says what will appear', async ({ page }) => {
    const company = await (
      await page.request.post(`${API}/companies`, { data: { name: 'Quiet Co' } })
    ).json();
    const opp = await (
      await page.request.post(`${API}/opportunities`, {
        data: { companyId: company.id, title: 'Intern', type: 'INTERNSHIP' },
      })
    ).json();
    const application = await (
      await page.request.post(`${API}/applications`, {
        data: { opportunityId: opp.id, channel: 'OFF_CAMPUS' },
      })
    ).json();
    await page.goto(`/applications/${application.id}`);
    await page.getByRole('tab', { name: 'emails' }).click();
    await expect(page.getByText('No emails on this application yet.')).toBeVisible();
  });

  // ---- Settings (NFR-008) -------------------------------------------------------------------

  const provider = (account: unknown) => ({
    provider: 'GOOGLE',
    name: 'Google',
    calendarName: 'Google Calendar',
    configured: true,
    revocation: 'AUTOMATIC',
    manageUrl: 'https://example.test/permissions',
    account,
  });
  const connected = (capabilities: string[]) => ({
    id: 'acct-1',
    email: 'asha@example.com',
    displayName: 'Asha Rao',
    status: 'CONNECTED',
    capabilities,
    grantedScopes: [],
    connectedAt: '2026-10-05T10:00:00.000Z',
    lastError: null,
  });

  test('Settings offers the read permission separately, and says what it cannot do', async ({
    page,
  }) => {
    await apiRoute(page, '/integrations', (r) =>
      r.fulfill({ json: [provider(connected(['MAIL_SEND']))] }),
    );
    let asked: Record<string, unknown> | null = null;
    await apiRoute(page, '/integrations/google/connect', (r) => {
      asked = r.request().postDataJSON() as Record<string, unknown>;
      return r.fulfill({
        status: 201,
        json: { authUrl: 'http://localhost:3000/settings?section=email&connected=google' },
      });
    });
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await expect(section).toContainText('Replies: not read.');
    await expect(section).toContainText(
      'ColdPrep cannot send, change or delete anything in your mailbox with it',
    );
    await section.getByRole('button', { name: 'Allow reading replies' }).click();
    await expect.poll(() => asked).not.toBeNull();
    expect(asked).toEqual({ capability: 'MAIL_READ' });
  });

  test('with reading on, the student can delete what was synced, after being told what that means', async ({
    page,
  }) => {
    await apiRoute(page, '/integrations', (r) =>
      r.fulfill({ json: [provider(connected(['MAIL_SEND', 'MAIL_READ']))] }),
    );
    let deleted = 0;
    await apiRoute(page, '/inbox/synced', (r) => {
      deleted += 1;
      return r.fulfill({ json: { deleted: 4 } });
    });
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await expect(section).toContainText('read-only, and shows them in the Placement Inbox');
    await section.getByRole('button', { name: 'Delete synced email' }).click();
    await expect(section).toContainText('This deletes every reply ColdPrep has stored');
    expect(deleted).toBe(0);
    await section.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText('Deleted 4 synced messages.')).toBeVisible();
    expect(deleted).toBe(1);
  });

  test('disconnecting says the replies it read go with it', async ({ page }) => {
    await apiRoute(page, '/integrations', (r) =>
      r.fulfill({ json: [provider(connected(['MAIL_SEND', 'MAIL_READ']))] }),
    );
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await section.getByRole('button', { name: 'Disconnect' }).click();
    await expect(section).toContainText('Replies ColdPrep read from your inbox are deleted too.');
  });
});
