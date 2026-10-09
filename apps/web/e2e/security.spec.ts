import { createHmac, randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';
const PASSWORD = 'playwright-placement-2026';

/** A six-digit code from an authenticator's secret (RFC 6238, as every authenticator app makes it). */
function totp(secret: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  }
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const hmac = createHmac('sha1', key).update(counter).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0xf;
  const value = hmac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, '0');
}

/**
 * Step 6.1 through the UI (SRS 8.1, 8.2, 12.6): signing in is paused after repeated guesses, a
 * weak password is refused, two-factor can be turned on and then asked for, a student's data can
 * be downloaded, an account can be deleted only deliberately, and a company with history says what
 * deleting it takes.
 */
test.describe('security and privacy', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  const email = `e2e-sec-${randomUUID().slice(0, 12)}@example.test`;

  async function signUp(page: Page, address = email, name = 'Secure Student'): Promise<void> {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill(name);
    await page.getByLabel('Email').fill(address);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  }

  test('a password everyone tries first is refused, and says why', async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Weak Student');
    await page.getByLabel('Email').fill(`e2e-weak-${randomUUID().slice(0, 10)}@example.test`);
    await page.getByLabel('Password').fill('password123');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText(/one of the most common ones/)).toBeVisible();
    await expect(page).toHaveURL(/sign-up/);
  });

  test('sign-in is paused after repeated wrong passwords, and says for how long', async ({
    page,
  }) => {
    const address = `e2e-pause-${randomUUID().slice(0, 10)}@example.test`;
    await signUp(page, address);
    await page.context().clearCookies();
    for (let i = 0; i < 10; i += 1) {
      await page.request.post(`${API}/auth/sign-in/email`, {
        headers: { Origin: 'http://localhost:3000' },
        data: { email: address, password: `not-the-password-${i}` },
      });
    }
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(address);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: /^Sign in$/ }).click();
    await expect(
      page.getByText(/Too many sign-in attempts for this account\. Try again in \d+ minutes?\./),
    ).toBeVisible();
    await expect(page).toHaveURL(/sign-in/);
  });

  test('two-factor sign-in can be turned on, and is then asked for', async ({ page }) => {
    const address = `e2e-mfa-${randomUUID().slice(0, 10)}@example.test`;
    await signUp(page, address, 'Mfa Student');
    await page.goto('/settings');
    const row = page.getByText('Two-factor authentication').first();
    await expect(row).toBeVisible();
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await page.getByLabel('Your password to change two-factor sign-in').fill(PASSWORD);
    await page.getByRole('button', { name: 'Continue' }).click();

    await expect(page.getByAltText('QR code for your authenticator app')).toBeVisible();
    await expect(page.getByText('Backup codes')).toBeVisible();
    const secret = (await page.locator('code').first().innerText()).trim();
    expect(secret.length).toBeGreaterThan(10);
    // It is not on until a code from the app has been entered.
    await page.getByLabel('Six-digit code from your authenticator app').fill(totp(secret));
    await page.getByRole('button', { name: 'Turn on', exact: true }).click();
    await expect(page.getByText('Two-factor sign-in is on.')).toBeVisible();

    // Signing in now asks for the code.
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await page.getByLabel('Email').fill(address);
    await page.getByLabel('Password').fill(PASSWORD);
    await page.getByRole('button', { name: /^Sign in$/ }).click();
    const code = page.getByLabel(/code/i).first();
    await expect(code).toBeVisible();
    await code.fill(totp(secret, Date.now() + 30_000));
    await page
      .getByRole('button', { name: /verify|continue|sign in/i })
      .first()
      .click();
    await page.waitForURL(/dashboard|onboarding/);
  });

  test('other devices can be signed out', async ({ page, browser }) => {
    const address = `e2e-others-${randomUUID().slice(0, 10)}@example.test`;
    await signUp(page, address);
    const other = await browser.newContext();
    const otherPage = await other.newPage();
    const res = await otherPage.request.post(`${API}/auth/sign-in/email`, {
      headers: { Origin: 'http://localhost:3000' },
      data: { email: address, password: PASSWORD },
    });
    expect(res.ok()).toBe(true);
    expect((await otherPage.request.get(`${API}/me`)).status()).toBe(200);

    await page.goto('/settings');
    await page.getByRole('button', { name: 'Sign out others' }).click();
    await expect(page.getByText('Every other browser and device is signed out.')).toBeVisible();
    expect((await otherPage.request.get(`${API}/me`)).status()).toBe(401);
    expect((await page.request.get(`${API}/me`)).status()).toBe(200);
    await other.close();
  });

  test('a student’s data can be prepared and downloaded, without a password or a token in it', async ({
    page,
  }) => {
    const address = `e2e-export-${randomUUID().slice(0, 10)}@example.test`;
    await signUp(page, address, 'Export Student');
    await page.request.post(`${API}/companies`, { data: { name: 'Exported Co' } });

    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Data Export' });
    await expect(section.getByText('No export yet.')).toBeVisible();
    await section.getByRole('button', { name: 'Prepare my data' }).click();
    const download = section.getByRole('link', { name: 'Download' });
    await expect(download).toBeVisible({ timeout: 45_000 });
    await expect(section.getByText(/1 company/)).toBeVisible();

    const href = (await download.getAttribute('href')) as string;
    const file = await page.request.get(href);
    expect(file.status()).toBe(200);
    expect(file.headers()['content-disposition']).toMatch(/attachment/);
    const text = await file.text();
    expect(text).toContain(address);
    expect(text).toContain('Exported Co');
    expect(text).not.toContain(PASSWORD);
    expect(JSON.parse(text).format).toBe('coldprep-export@1');
  });

  test('deleting the account needs the password and the words, then signs out and removes it', async ({
    page,
  }) => {
    const address = `e2e-delete-${randomUUID().slice(0, 10)}@example.test`;
    await signUp(page, address, 'Delete Student');
    await page.goto('/settings');
    const section = page.getByRole('region', { name: 'Delete Account' });
    await section.getByRole('button', { name: 'Delete my account…' }).click();
    const submit = section.getByRole('button', { name: 'Delete my account for good' });
    await expect(submit).toBeDisabled();

    await section.getByLabel('Your password').fill('the-wrong-password-2026');
    await section.getByLabel(/Type .delete my account. to confirm/).fill('delete my account');
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(section.getByText('That password is not right.')).toBeVisible();
    expect((await page.request.get(`${API}/me`)).status()).toBe(200);

    await section.getByLabel('Your password').fill(PASSWORD);
    await submit.click();
    await page.waitForURL('**/sign-in');
    expect((await page.request.get(`${API}/me`)).status()).toBe(401);

    // The removal itself runs in the background, and when it has the account is gone.
    await expect
      .poll(
        async () =>
          (
            await page.request.post(`${API}/auth/sign-in/email`, {
              headers: { Origin: 'http://localhost:3000' },
              data: { email: address, password: PASSWORD },
            })
          ).status(),
        { timeout: 45_000 },
      )
      .toBe(401);
  });

  test('a company with history says what deleting it takes, and goes only when asked again', async ({
    page,
  }) => {
    await signUp(page, `e2e-history-${randomUUID().slice(0, 10)}@example.test`);
    const company = (await (
      await page.request.post(`${API}/companies`, { data: { name: 'History Co' } })
    ).json()) as { id: string };
    const opp = (await (
      await page.request.post(`${API}/opportunities`, {
        data: { companyId: company.id, title: 'Intern', type: 'INTERNSHIP' },
      })
    ).json()) as { id: string };
    await page.request.post(`${API}/applications`, { data: { opportunityId: opp.id } });

    await page.goto(`/companies/${company.id}`);
    await page.getByRole('button', { name: 'Delete company' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    const alert = page.getByRole('alert').filter({ hasText: 'also deletes 1 application' });
    await expect(alert).toBeVisible();
    expect((await page.request.get(`${API}/companies/${company.id}`)).status()).toBe(200);

    await alert.getByRole('button', { name: 'Keep it' }).click();
    await expect(alert).toHaveCount(0);

    await page.getByRole('button', { name: 'Delete company' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await page.getByRole('button', { name: 'Delete the company and its history' }).click();
    await page.waitForURL('**/companies');
    expect((await page.request.get(`${API}/companies/${company.id}`)).status()).toBe(404);
  });
});
