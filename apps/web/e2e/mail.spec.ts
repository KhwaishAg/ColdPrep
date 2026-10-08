import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';
import { detail } from './support/outreach-fixtures';

const API = new URL(process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000').origin;

/**
 * Step 4.1 through the UI (FR-026, FR-029, FR-030, UI 30).
 *
 * Connecting a real mailbox and sending a real email need a real provider, so these
 * serve the screens what the API would answer, and check what the student sees and what
 * the screen asks of the API: the permission it asks for is sending only, a send asks
 * twice and names exactly what will go, a failure that may have gone through is never
 * dressed up as a plain failure, and a send that did not report back is not called sent.
 * The sending logic itself is tested against a fake mailbox in the API suite.
 */
test.describe('connecting email and sending', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Mail Student');
    await page.getByLabel('Email').fill(`e2e-mail-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  // ---- Settings → Email Accounts ---------------------------------------------------------

  const provider = (name: 'GOOGLE' | 'MICROSOFT', over: Record<string, unknown> = {}) => ({
    provider: name,
    name: name === 'GOOGLE' ? 'Google' : 'Microsoft',
    calendarName: name === 'GOOGLE' ? 'Google Calendar' : 'Outlook Calendar',
    configured: true,
    revocation: name === 'GOOGLE' ? 'AUTOMATIC' : 'MANUAL',
    manageUrl: 'https://example.test/permissions',
    account: null,
    ...over,
  });
  const account = (capabilities: string[], over: Record<string, unknown> = {}) => ({
    id: 'acct-1',
    email: 'asha@example.com',
    displayName: 'Asha Rao',
    status: 'CONNECTED',
    capabilities,
    grantedScopes: [],
    connectedAt: '2026-10-05T10:00:00.000Z',
    lastError: null,
    ...over,
  });

  async function serveIntegrations(page: Page, list: unknown[]) {
    await page.route(
      (url) => url.origin === API && url.pathname === '/integrations',
      (route) => route.fulfill({ json: list }),
    );
  }

  test('Email Accounts says what it asks for, and that it cannot read your mail', async ({
    page,
  }) => {
    await serveIntegrations(page, [provider('GOOGLE'), provider('MICROSOFT')]);
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await expect(section).toContainText('Gmail');
    await expect(section).toContainText('Outlook');
    await expect(section).toContainText('ColdPrep asks only to send email as you');
    await expect(section).toContainText('It cannot read your mail, contacts or files.');
    await expect(section).toContainText('at most 20 emails a day');
    await expect(section.getByRole('button', { name: 'Connect Gmail' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Connect Outlook' })).toBeVisible();
  });

  test('connecting Gmail asks for the send permission only, and comes back to the same place', async ({
    page,
  }) => {
    await serveIntegrations(page, [provider('GOOGLE'), provider('MICROSOFT')]);
    let asked: Record<string, unknown> | null = null;
    await page.route(
      (url) => url.origin === API && url.pathname === '/integrations/google/connect',
      (route) => {
        asked = route.request().postDataJSON() as Record<string, unknown>;
        // The consent screen is the provider's; here it sends the browser straight back.
        return route.fulfill({
          status: 201,
          json: { authUrl: 'http://localhost:3000/settings?section=email&connected=google' },
        });
      },
    );
    await page.goto('/settings');
    await page
      .getByRole('region', { name: 'Email Accounts' })
      .getByRole('button', { name: 'Connect Gmail' })
      .click();
    expect(asked).toEqual({ capability: 'MAIL_SEND' });
    await expect(page.getByText('Gmail connected for sending')).toBeVisible({ timeout: 15_000 });
  });

  test('a connected account shows where it sends from, and that it can only send', async ({
    page,
  }) => {
    await serveIntegrations(page, [
      provider('GOOGLE', { account: account(['MAIL_SEND']) }),
      provider('MICROSOFT'),
    ]);
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await expect(section).toContainText('Sends from asha@example.com');
    await expect(section).toContainText(
      'Permission to send only. ColdPrep cannot read your inbox.',
    );
    await expect(section.getByRole('button', { name: 'Disconnect' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Connect Gmail' })).toHaveCount(0);
  });

  test('disconnecting says it also removes the calendar when they are the same connection', async ({
    page,
  }) => {
    await serveIntegrations(page, [
      provider('GOOGLE', { account: account(['MAIL_SEND', 'CALENDAR']) }),
      provider('MICROSOFT'),
    ]);
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await section.getByRole('button', { name: 'Disconnect' }).click();
    await expect(section).toContainText('This also disconnects your Google calendar');
    await expect(section.getByRole('button', { name: 'Confirm disconnect' })).toBeVisible();
  });

  test('a calendar-only connection does not count as email', async ({ page }) => {
    await serveIntegrations(page, [
      provider('GOOGLE', { account: account(['CALENDAR']) }),
      provider('MICROSOFT', { account: account(['MAIL_SEND'], { email: 'asha@outlook.example' }) }),
    ]);
    await page.goto('/settings');
    const email = page.getByRole('region', { name: 'Email Accounts' });
    await expect(email.getByRole('button', { name: 'Connect Gmail' })).toBeVisible();
    await expect(email).toContainText('Sends from asha@outlook.example');
  });

  test('says plainly when a permission was declined on the consent screen', async ({ page }) => {
    await serveIntegrations(page, [provider('GOOGLE'), provider('MICROSOFT')]);
    await page.goto('/settings?section=email&connect_error=partial&provider=google');
    await expect(
      page.getByText('You did not allow the permission ColdPrep asked for'),
    ).toBeVisible();
  });

  test('a provider that is not set up says so, instead of offering a button that cannot work', async ({
    page,
  }) => {
    await serveIntegrations(page, [
      provider('GOOGLE', { configured: false }),
      provider('MICROSOFT'),
    ]);
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Email Accounts' });
    await expect(section).toContainText('Google is not set up on this ColdPrep yet');
    await expect(section.getByRole('button', { name: 'Connect Gmail' })).toHaveCount(0);
  });

  // ---- the composer: sending -------------------------------------------------------------------

  const ready = () =>
    detail({
      send: {
        available: true,
        reason: null,
        account: { email: 'asha@example.com', provider: 'GOOGLE' },
      },
    });

  /** Serves the composer, the confirmation step and the job, and records what is asked. */
  async function serve(
    page: Page,
    opts: {
      before?: Record<string, unknown>;
      after?: Record<string, unknown>;
      prepare?: { status?: number; json: unknown };
      job?: Record<string, unknown>;
    } = {},
  ) {
    let sent = false;
    const asked: { prepared: number; sends: Record<string, unknown>[] } = {
      prepared: 0,
      sends: [],
    };
    await page.route(
      (url) => url.origin === API && url.pathname === '/outreach/draft-1',
      (route) =>
        route.fulfill({
          json: sent ? (opts.after ?? opts.before ?? ready()) : (opts.before ?? ready()),
        }),
    );
    await page.route(
      (url) => url.origin === API && url.pathname === '/outreach/draft-1/send/prepare',
      (route) => {
        asked.prepared += 1;
        return route.fulfill(
          opts.prepare ?? {
            json: {
              token: 'confirmation-token-confirmation-token',
              expiresInSeconds: 600,
              from: { email: 'asha@example.com', provider: 'GOOGLE' },
              to: { name: 'Rahul Sharma', email: 'rahul@xyz.ai' },
              subject: 'ML Engineering Intern at XYZ AI',
              version: 1,
              previous: [],
              attachments: [],
              checks: [],
            },
          },
        );
      },
    );
    await page.route(
      (url) => url.origin === API && url.pathname === '/outreach/draft-1/send',
      (route) => {
        asked.sends.push(route.request().postDataJSON() as Record<string, unknown>);
        return route.fulfill({ status: 202, json: { jobId: 'send-job', status: 'QUEUED' } });
      },
    );
    await page.route(
      (url) => url.origin === API && url.pathname === '/jobs/send-job',
      (route) => {
        sent = true;
        return route.fulfill({
          json: opts.job ?? {
            jobId: 'send-job',
            status: 'SUCCEEDED',
            progress: 100,
            progressMessage: 'Your email was sent.',
          },
        });
      },
    );
    return asked;
  }

  const sentDetail = () =>
    detail({
      status: 'SENT',
      sentAt: '2026-10-07T11:00:00.000Z',
      send: {
        available: false,
        reason: 'This email has been sent.',
        account: { email: 'asha@example.com', provider: 'GOOGLE' },
      },
      messages: [
        {
          id: 'm1',
          provider: 'GOOGLE',
          providerMessageId: 'gm-1',
          providerThreadId: 'gt-1',
          fromEmail: 'asha@example.com',
          toEmails: ['rahul@xyz.ai'],
          subject: 'ML Engineering Intern at XYZ AI',
          sentAt: '2026-10-07T11:00:00.000Z',
        },
      ],
      attempts: [{ id: 'a1', outcome: 'SENT', at: '2026-10-07T11:00:00.000Z', mayHaveSent: false }],
    });

  const open = (page: Page) => page.goto('/off-campus/outreach/draft-1');

  test('the Send button is on when everything is ready, and says where it sends from', async ({
    page,
  }) => {
    await serve(page);
    await open(page);
    await expect(page.getByRole('button', { name: 'Send email' })).toBeEnabled();
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText(
      'Ready to send from asha@example.com. You will be asked to confirm first.',
    );
  });

  test('it asks first, names exactly what will go, and only then sends, with the confirmation', async ({
    page,
  }) => {
    const asked = await serve(page, { after: sentDetail() });
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();

    const dialog = page.getByRole('dialog', { name: 'Send this email?' });
    await expect(dialog).toContainText(
      'You’re about to send this email from your connected account.',
    );
    await expect(dialog).toContainText('asha@example.com');
    await expect(dialog).toContainText('Rahul Sharma <rahul@xyz.ai>');
    await expect(dialog).toContainText('ML Engineering Intern at XYZ AI');
    await expect(dialog).toContainText('This confirmation is for this exact email');
    // Checking sent nothing.
    expect(asked.prepared).toBe(1);
    expect(asked.sends).toHaveLength(0);

    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    // Once it is done the dialog is retitled, so find it by role alone.
    const done = page.getByRole('dialog', { name: 'Email sent' });
    await expect(done).toContainText('Your email was sent.', { timeout: 15_000 });
    expect(asked.sends).toEqual([{ token: 'confirmation-token-confirmation-token' }]);
    await done.getByRole('button', { name: 'Close' }).first().click();

    // The page now shows what happened: sent, with its history, and no longer editable.
    const status = page.getByRole('region', { name: 'Sending' });
    await expect(status).toContainText('from asha@example.com to rahul@xyz.ai');
    await expect(status).toContainText('It is in your Sent folder.');
    await expect(page.getByRole('region', { name: 'Send history' })).toContainText('Sent');
    await expect(page.getByLabel('Message')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
  });

  test('nothing is sent if the student cancels', async ({ page }) => {
    const asked = await serve(page);
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    const dialog = page.getByRole('dialog', { name: 'Send this email?' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(asked.sends).toHaveLength(0);
  });

  test('warns about an earlier email to the same address', async ({ page }) => {
    await serve(page, {
      prepare: {
        json: {
          token: 'confirmation-token-confirmation-token',
          expiresInSeconds: 600,
          from: { email: 'asha@example.com', provider: 'GOOGLE' },
          to: { name: 'Rahul Sharma', email: 'rahul@xyz.ai' },
          subject: 'Hello',
          version: 1,
          previous: [{ sentAt: '2026-09-30T10:00:00.000Z', subject: 'Earlier' }],
          attachments: [],
          checks: [],
        },
      },
    });
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    await expect(page.getByRole('dialog')).toContainText('You have already emailed this address');
    await expect(page.getByRole('dialog')).toContainText(
      'Make sure a second email is what you want.',
    );
  });

  test('a send the provider refused says nothing went out, and offers to try again', async ({
    page,
  }) => {
    await serve(page, {
      job: {
        jobId: 'send-job',
        status: 'FAILED',
        progress: 50,
        failureReason: 'Google did not accept that email, and nothing was sent.',
      },
      after: detail({
        status: 'DELIVERY_FAILED',
        lastError: 'Google did not accept that email, and nothing was sent.',
        send: {
          available: true,
          reason: null,
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
        attempts: [
          { id: 'a1', outcome: 'FAILED', at: '2026-10-07T11:00:00.000Z', mayHaveSent: false },
        ],
      }),
    });
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Not sent' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(dialog).toContainText('nothing was sent');
    await expect(dialog).not.toContainText('Sent folder');
    await dialog.getByRole('button', { name: 'Close' }).first().click();

    const status = page.getByRole('region', { name: 'Sending' });
    await expect(status).toContainText('This was not sent.');
    await expect(status).toContainText('Nothing went out. You can send it again.');
    await expect(page.getByRole('region', { name: 'Send history' })).toContainText('Not sent');
    // It can be edited and sent again.
    await expect(page.getByLabel('Message')).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Send email' })).toBeEnabled();
  });

  test('a send that may have gone is never dressed up as a plain failure, and is not called sent', async ({
    page,
  }) => {
    const reason =
      'Google had a problem, and ColdPrep cannot tell whether the email went. Check your Sent folder before trying again.';
    await serve(page, {
      job: { jobId: 'send-job', status: 'FAILED', progress: 50, failureReason: reason },
      after: detail({
        status: 'DELIVERY_FAILED',
        lastError: reason,
        send: {
          available: true,
          reason: null,
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
        attempts: [
          { id: 'a1', outcome: 'FAILED', at: '2026-10-07T11:00:00.000Z', mayHaveSent: true },
        ],
      }),
    });
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(dialog.getByRole('heading', { name: 'Check whether it went' })).toBeVisible({
      timeout: 15_000,
    });
    await expect(dialog).toContainText('ColdPrep has not recorded it as sent');
    await expect(dialog).toContainText('would email them twice');
    await dialog.getByRole('button', { name: 'Close' }).first().click();

    const status = page.getByRole('region', { name: 'Sending' });
    await expect(status).toContainText('ColdPrep cannot tell whether this went.');
    await expect(status).toContainText('It is not recorded as sent.');
    await expect(page.getByRole('region', { name: 'Send history' })).toContainText(
      'Could not confirm it was sent',
    );
    await expect(status).not.toContainText('It is in your Sent folder.');
  });

  test('says why it cannot be sent, when it cannot, and offers the way to fix it', async ({
    page,
  }) => {
    const reason =
      'The recipient has no email address yet. Add one to the contact on the company page.';
    await serve(page, {
      before: detail({
        send: {
          available: false,
          reason,
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
        recipientHasEmail: false,
      }),
    });
    await open(page);
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText(reason);
  });

  test('a refusal at the confirmation step is shown, and nothing is sent', async ({ page }) => {
    const reason =
      'You have sent 20 emails in the last day, which is the most ColdPrep sends in a day. This protects your address from looking like spam. Try again tomorrow.';
    const asked = await serve(page, {
      prepare: {
        status: 400,
        json: {
          statusCode: 400,
          code: 'VALIDATION_FAILED',
          message: reason,
          correlationId: 'c',
          timestamp: '2026-10-07T00:00:00.000Z',
        },
      },
    });
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    await expect(page.getByRole('dialog')).toContainText('the most ColdPrep sends in a day');
    await expect(
      page.getByRole('dialog').getByRole('button', { name: 'Send', exact: true }),
    ).toHaveCount(0);
    expect(asked.sends).toHaveLength(0);
  });

  test('is not sendable with unsaved changes, and says to save first', async ({ page }) => {
    await serve(page);
    await open(page);
    await page.getByLabel('Subject').fill('A different subject');
    await expect(page.getByRole('button', { name: 'Send email' })).toBeDisabled();
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText(
      'Save your changes, then you can send.',
    );
  });

  test('an email on its way keeps looking until it has gone', async ({ page }) => {
    let polls = 0;
    await page.route(
      (url) => url.origin === API && url.pathname === '/outreach/draft-1',
      (route) => {
        polls += 1;
        return route.fulfill({
          json:
            polls < 3
              ? detail({
                  status: 'QUEUED',
                  send: { available: false, reason: 'This email is being sent.', account: null },
                })
              : sentDetail(),
        });
      },
    );
    await open(page);
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText(
      'Sending your email...',
    );
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText(
      'It is in your Sent folder.',
      {
        timeout: 15_000,
      },
    );
  });

  test('the confirmation names every file that will go', async ({ page }) => {
    await serve(page, {
      before: detail({
        send: {
          available: true,
          reason: null,
          account: { email: 'asha@example.com', provider: 'GOOGLE' },
        },
      }),
      prepare: {
        json: {
          token: 'confirmation-token-confirmation-token',
          expiresInSeconds: 600,
          from: { email: 'asha@example.com', provider: 'GOOGLE' },
          to: { name: 'Rahul Sharma', email: 'rahul@xyz.ai' },
          subject: 'ML Engineering Intern at XYZ AI',
          version: 1,
          previous: [],
          attachments: [
            { id: 'a1', fileName: 'Asha Resume.pdf', sizeBytes: 150_000 },
            { id: 'a2', fileName: 'Portfolio.pdf', sizeBytes: 2_500_000 },
          ],
          checks: [],
        },
      },
    });
    await open(page);
    await page.getByRole('button', { name: 'Send email' }).click();
    const dialog = page.getByRole('dialog', { name: 'Send this email?' });
    await expect(dialog).toContainText('Files');
    await expect(dialog).toContainText('Asha Resume.pdf (146 KB)');
    await expect(dialog).toContainText('Portfolio.pdf (2.4 MB)');
  });

  test('a sent email records which files went with it', async ({ page }) => {
    await serve(page, {
      before: detail({
        status: 'SENT',
        sentAt: '2026-10-07T11:00:00.000Z',
        attachments: [
          {
            id: 'a1',
            kind: 'RESUME',
            fileName: 'Asha Resume.pdf',
            mimeType: 'application/pdf',
            sizeBytes: 150_000,
          },
        ],
        messages: [
          {
            id: 'm1',
            provider: 'GOOGLE',
            providerMessageId: 'gm-1',
            providerThreadId: 'gt-1',
            fromEmail: 'asha@example.com',
            toEmails: ['rahul@xyz.ai'],
            subject: 'ML Engineering Intern at XYZ AI',
            sentAt: '2026-10-07T11:00:00.000Z',
          },
        ],
        send: { available: false, reason: 'This email has been sent.', account: null },
      }),
    });
    await open(page);
    await expect(page.getByRole('region', { name: 'Sending' })).toContainText(
      'With 1 file: Asha Resume.pdf.',
    );
  });
});
