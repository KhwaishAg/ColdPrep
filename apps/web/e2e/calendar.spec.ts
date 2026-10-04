import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

/**
 * Step 2.2 through the UI: the calendar views, adding and editing an event with
 * reminders, the bell, and the Calendar and Notifications settings. Provider
 * connections are exercised with fakes in the API tests; here no provider is
 * connected, which is exactly the state a new student is in.
 */
test.describe('calendar', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Calendar Student');
    await page.getByLabel('Email').fill(`e2e-cal-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
    await page.goto('/calendar');
  });

  /** A datetime-local value (YYYY-MM-DDTHH:mm), a number of days from now at 10:00. */
  const localStart = (daysAhead: number): string => {
    const d = new Date(Date.now() + daysAhead * 86_400_000);
    d.setHours(10, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  async function addEvent(
    page: Page,
    title: string,
    kind = 'Online assessment',
    daysAhead?: number,
  ) {
    await page.getByRole('button', { name: 'Add event' }).first().click();
    await page.getByLabel('Title', { exact: true }).fill(title);
    await page.getByLabel('Kind').selectOption({ label: kind });
    if (daysAhead !== undefined) await page.getByLabel('Starts').fill(localStart(daysAhead));
    await page.getByLabel('Title', { exact: true }).press('Enter');
    await expect(page.getByText('Event added')).toBeVisible();
  }

  test('a new student sees an empty calendar that says what to do', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
    await expect(page.getByRole('group', { name: 'Calendar view' })).toBeVisible();
    await expect(page.getByRole('grid', { name: 'Month' })).toBeVisible();
    await expect(page.getByText('Nothing coming up.')).toBeVisible();
    await expect(page.getByText(/Nothing in this month/)).toBeVisible();
    // No calendar connected: it offers the way to connect one.
    await expect(page.getByRole('link', { name: /Connect Google or Outlook/ })).toBeVisible();
  });

  test('an event added here shows in Upcoming and on every view', async ({ page }) => {
    await addEvent(page, 'Epsilon online assessment');

    const upcoming = page.getByRole('complementary', { name: 'Upcoming' });
    await expect(upcoming.getByText('Tomorrow')).toBeVisible();
    await expect(upcoming.getByText('Epsilon online assessment')).toBeVisible();
    // Category is a label and an icon, never colour alone (UI 46).
    await expect(upcoming.getByText(/Online assessment · 10:00 am/)).toBeVisible();

    await page.getByRole('button', { name: 'Agenda' }).click();
    await expect(
      page
        .getByRole('region', { name: 'Calendar events' })
        .getByRole('region', { name: 'Tomorrow' })
        .getByText('Epsilon online assessment'),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Week' }).click();
    // Weeks start on Monday: tomorrow is next week when today is a Sunday.
    if (new Date().getDay() === 0) await page.getByRole('button', { name: 'Next' }).click();
    await expect(
      page
        .getByRole('region', { name: 'Calendar events' })
        .getByRole('region', { name: 'Tomorrow' })
        .getByText('Epsilon online assessment'),
    ).toBeVisible();
  });

  test('paging moves the window, and Today brings it back', async ({ page }) => {
    const title = page.getByRole('heading', { level: 2 }).first();
    const now = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(
      new Date(),
    );
    await expect(page.getByText(now, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText(now, { exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'Today' }).click();
    await expect(page.getByText(now, { exact: true })).toBeVisible();
    await expect(title).toBeVisible();
  });

  test('a new event carries the default reminders, which can be changed and are kept', async ({
    page,
  }) => {
    // Three days out, so both default reminders are still ahead (a 1-day reminder for
    // tomorrow-morning is rightly skipped once it is past 10am).
    await addEvent(page, 'Reminder test', 'Interview', 3);
    await page.getByRole('complementary', { name: 'Upcoming' }).getByText('Reminder test').click();

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel('1 hour before')).toBeChecked();
    await expect(dialog.getByLabel('1 day before')).toBeChecked();
    await expect(dialog.getByLabel('10 minutes before')).not.toBeChecked();

    await dialog.getByLabel('1 day before').uncheck();
    await dialog.getByLabel('3 hours before').check();
    await dialog.getByLabel('Title', { exact: true }).press('Enter');
    await expect(page.getByText('Event updated')).toBeVisible();

    await page.getByRole('complementary', { name: 'Upcoming' }).getByText('Reminder test').click();
    await expect(page.getByRole('dialog').getByLabel('3 hours before')).toBeChecked();
    await expect(page.getByRole('dialog').getByLabel('1 day before')).not.toBeChecked();
  });

  test('an event can be edited and deleted', async ({ page }) => {
    await addEvent(page, 'Before');
    const upcoming = page.getByRole('complementary', { name: 'Upcoming' });
    await upcoming.getByText('Before', { exact: true }).click();
    await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('After');
    await page.getByRole('dialog').getByLabel('Title', { exact: true }).press('Enter');
    await expect(upcoming.getByText('After', { exact: true })).toBeVisible();

    await upcoming.getByText('After', { exact: true }).click();
    await page.getByRole('button', { name: 'Delete event' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText('Event deleted')).toBeVisible();
    await expect(upcoming.getByText('After', { exact: true })).toBeHidden();
  });

  test('says no calendar is connected, instead of failing silently, when adding to one', async ({
    page,
  }) => {
    await addEvent(page, 'Needs a calendar');
    await page
      .getByRole('complementary', { name: 'Upcoming' })
      .getByText('Needs a calendar')
      .click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add to calendar' }).click();
    await expect(page.getByText('No calendar is connected yet.')).toBeVisible();
  });

  test('the bell opens and says when there is nothing new', async ({ page }) => {
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByRole('dialog', { name: 'Notifications' })).toContainText(
      'all caught up',
    );
  });
});

test.describe('calendar and notification settings', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Settings Student');
    await page.getByLabel('Email').fill(`e2e-set-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
    await page.goto('/settings');
  });

  test('lists both calendars with their state, and asks only for what it needs', async ({
    page,
  }) => {
    const calendar = page.getByRole('region', { name: 'Calendar' });
    await expect(calendar.getByText('Google Calendar', { exact: true })).toBeVisible();
    await expect(calendar.getByText('Outlook Calendar', { exact: true })).toBeVisible();
    // Not connected, and the status is words as well as colour.
    await expect(calendar.getByText('Not connected').first()).toBeVisible();
  });

  test('reminders can be switched off and the defaults changed, and both are remembered', async ({
    page,
  }) => {
    const notifications = page.getByRole('region', { name: 'Notifications' });
    const toggle = notifications.getByRole('switch', { name: 'Remind me before events' });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(notifications.getByText(/Off\. No reminders are delivered/)).toBeVisible();

    await notifications.getByLabel('10 minutes before').click();
    await expect(notifications.getByLabel('10 minutes before')).toBeChecked();

    await page.reload();
    const again = page.getByRole('region', { name: 'Notifications' });
    await expect(again.getByRole('switch', { name: 'Remind me before events' })).not.toBeChecked();
    await expect(again.getByLabel('10 minutes before')).toBeChecked();
  });

  test('the integrations page lists the calendars too', async ({ page }) => {
    await page.goto('/integrations');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Integrations');
    await expect(page.getByText('Google Calendar', { exact: true })).toBeVisible();
    await expect(page.getByText('Outlook Calendar', { exact: true })).toBeVisible();
  });
});
