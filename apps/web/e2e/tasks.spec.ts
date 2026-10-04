import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 2.3 through the UI (SRS §12.5): a task can be created, moved between
 * columns, completed and linked to an application, and Today shows what is due
 * today and what is overdue.
 */
test.describe('tasks, the board and Today', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Task Student');
    await page.getByLabel('Email').fill(`e2e-task-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);
  });

  /** A due date `daysAgo` days before today, in the browser's own zone, as the app would send it. */
  const dueIso = (daysFromNow: number): string => {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(23, 59, 0, 0);
    return d.toISOString();
  };

  async function createTask(page: Page, body: object) {
    const res = await page.request.post(`${API}/tasks`, { data: body });
    if (!res.ok()) throw new Error(`task API returned ${res.status()}`);
    return (await res.json()) as { id: string };
  }

  test('Today starts empty and says what to do', async ({ page }) => {
    await page.goto('/today');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Today');
    await expect(page.getByText('0 / 0 tasks complete')).toBeVisible();
    await expect(page.getByText(/Nothing due today/)).toBeVisible();
  });

  test('a task added on Today is grouped, can be ticked off, and can be reopened', async ({
    page,
  }) => {
    await page.goto('/today');
    await page.getByRole('textbox', { name: 'Add a task for today' }).fill('Revise SQL joins');
    await page.getByLabel('Priority', { exact: true }).selectOption({ label: 'Must do' });
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText('Task added')).toBeVisible();

    const group = page.getByRole('region', { name: 'Must do' });
    await expect(group.getByText('Revise SQL joins')).toBeVisible();
    await expect(page.getByText('0 / 1 tasks complete')).toBeVisible();

    const box = page.getByRole('checkbox', { name: 'Complete: Revise SQL joins' });
    await box.click();
    await expect(page.getByRole('checkbox', { name: 'Reopen: Revise SQL joins' })).toBeChecked();
    await expect(page.getByText('1 / 1 tasks complete')).toBeVisible();
    // It stays on the list, so the progress reads as progress.
    await expect(group.getByText('Revise SQL joins')).toBeVisible();

    await page.getByRole('checkbox', { name: 'Reopen: Revise SQL joins' }).click();
    await expect(page.getByText('0 / 1 tasks complete')).toBeVisible();
  });

  test('shows what is overdue, flagged and first, and leaves out what is due later', async ({
    page,
  }) => {
    await createTask(page, { title: 'Due today', priority: 'SHOULD_DO', dueAt: dueIso(0) });
    await createTask(page, {
      title: 'Overdue follow-up',
      priority: 'SHOULD_DO',
      dueAt: dueIso(-2),
    });
    await createTask(page, { title: 'Due next week', priority: 'SHOULD_DO', dueAt: dueIso(7) });
    await page.goto('/today');

    const group = page.getByRole('region', { name: 'Should do' });
    await expect(group.getByText('Overdue follow-up')).toBeVisible();
    await expect(group.getByText(/Overdue ·/)).toBeVisible();
    await expect(page.getByText('Due next week')).toBeHidden();
    // The overdue one comes before the one due today.
    const rows = group.getByRole('listitem');
    await expect(rows.first()).toContainText('Overdue follow-up');
    await expect(page.getByText(/1 overdue/)).toBeVisible();
  });

  test('the dashboard shows Today and ticking a task updates it', async ({ page }) => {
    await createTask(page, {
      title: 'Send 3 outreach emails',
      priority: 'MUST_DO',
      dueAt: dueIso(0),
      estimateMinutes: 20,
    });
    await page.goto('/dashboard');
    const section = page.getByRole('region', { name: 'Today' });
    await expect(section.getByText('Your placement priorities for today.')).toBeVisible();
    await expect(section.getByText('Send 3 outreach emails')).toBeVisible();
    await expect(section.getByText('20m')).toBeVisible();

    await section.getByRole('checkbox', { name: 'Complete: Send 3 outreach emails' }).click();
    await expect(
      section.getByRole('checkbox', { name: 'Reopen: Send 3 outreach emails' }),
    ).toBeChecked();
    await expect(section.getByText('1/1')).toBeVisible();
  });

  test('the board has the five default columns', async ({ page }) => {
    await page.goto('/tasks');
    for (const name of ['Backlog', 'This Week', 'Today', 'In Progress', 'Done']) {
      await expect(page.getByRole('region', { name, exact: true })).toBeVisible();
    }
  });

  test('a task can be created, linked to an application, edited, moved and deleted', async ({
    page,
  }) => {
    const company = await page.request.post(`${API}/companies`, {
      data: { name: 'Initech', domain: `initech-${randomUUID().slice(0, 6)}.example` },
    });
    const companyId = ((await company.json()) as { id: string }).id;
    const opp = await page.request.post(`${API}/opportunities`, {
      data: { companyId, title: 'Backend intern', type: 'INTERNSHIP' },
    });
    const oppId = ((await opp.json()) as { id: string }).id;
    await page.request.post(`${API}/applications`, { data: { opportunityId: oppId } });

    await page.goto('/tasks');
    await page.getByRole('button', { name: 'Add task', exact: true }).first().click();
    await page.getByLabel('Task', { exact: true }).fill('Prepare Initech LP answers');
    await page.getByLabel('Priority').selectOption({ label: 'Must do' });
    await page.getByLabel('Estimate (minutes)').fill('45');
    await page.getByLabel('Application').selectOption({ label: 'Initech · Backend intern' });
    await page.getByLabel('Task', { exact: true }).press('Enter');
    await expect(page.getByText('Task added')).toBeVisible();

    const backlog = page.getByRole('region', { name: 'Backlog', exact: true });
    const card = backlog.getByText('Prepare Initech LP answers');
    await expect(card).toBeVisible();
    // Linked to the application, so the card says which company it is about.
    await expect(backlog.getByText('Initech', { exact: true })).toBeVisible();

    // Open it, rename it, and move it to In Progress from the dialog.
    await card.click();
    await page.getByLabel('Task', { exact: true }).fill('Prepare Initech behavioural answers');
    await page.getByLabel('Column', { exact: true }).selectOption({ label: 'In Progress' });
    await page.getByLabel('Task', { exact: true }).press('Enter');
    await expect(page.getByText('Task updated')).toBeVisible();

    const working = page.getByRole('region', { name: 'In Progress', exact: true });
    await expect(working.getByText('Prepare Initech behavioural answers')).toBeVisible();
    await expect(backlog.getByText('Prepare Initech behavioural answers')).toBeHidden();

    // Ticking it off moves it to Done.
    await working
      .getByRole('checkbox', { name: 'Complete: Prepare Initech behavioural answers' })
      .click();
    const done = page.getByRole('region', { name: 'Done', exact: true });
    await expect(done.getByText('Prepare Initech behavioural answers')).toBeVisible();

    // And it can be deleted.
    await done.getByText('Prepare Initech behavioural answers').click();
    await page.getByRole('button', { name: 'Delete task' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await expect(page.getByText('Task deleted')).toBeVisible();
    await expect(done.getByText('Prepare Initech behavioural answers')).toBeHidden();
  });

  test('N opens a new task, and a card can be moved with the keyboard alone', async ({
    page,
  }, testInfo) => {
    // dnd-kit cannot keyboard-move into a column that is scrolled out of view, which is most of
    // them on a phone; there the dialog's Column select is the keyboard route, and is tested above.
    test.skip(testInfo.project.name === 'mobile', 'columns are off-screen at phone width');

    await createTask(page, { title: 'Keyboard mover' });
    await page.goto('/tasks');
    await page
      .getByRole('region', { name: 'Backlog', exact: true })
      .getByText('Keyboard mover')
      .waitFor();

    await page.keyboard.press('n');
    await expect(page.getByRole('dialog', { name: 'Add a task' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();

    // Space lifts the card, an arrow moves it one column, Space drops it.
    const card = page.getByRole('button', { name: /^Keyboard mover\./ });
    await card.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
    const saved = page.waitForResponse((r) => r.url().includes('/move'));
    await page.keyboard.press('Space');
    await saved;
    await expect(
      page.getByRole('region', { name: 'This Week', exact: true }).getByText('Keyboard mover'),
    ).toBeVisible();
    // The move was saved, not just drawn.
    await page.reload();
    await expect(
      page.getByRole('region', { name: 'This Week', exact: true }).getByText('Keyboard mover'),
    ).toBeVisible();
  });

  test('a card can be dragged to another column and stays there', async ({ page }, testInfo) => {
    // On a phone the target column is off-screen and a drag starts with a long press, so
    // the keyboard test above is what covers it there.
    test.skip(testInfo.project.name !== 'desktop', 'pointer drag is checked at desktop width');

    await createTask(page, { title: 'Drag me' });
    await page.goto('/tasks');
    const card = page.getByRole('button', { name: /^Drag me\./ });
    const target = page.getByRole('region', { name: 'Today', exact: true });
    await card.waitFor();

    const from = (await card.boundingBox())!;
    const to = (await target.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 12, {
      steps: 4,
    });
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 12 });
    const saved = page.waitForResponse((r) => r.url().includes('/move'));
    await page.mouse.up();
    await saved;

    await expect(target.getByText('Drag me')).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole('region', { name: 'Today', exact: true }).getByText('Drag me'),
    ).toBeVisible();
  });

  test('columns can be added, renamed and deleted', async ({ page }) => {
    await page.goto('/tasks');
    await page.getByRole('button', { name: 'Add column' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Waiting on others');
    await page.getByLabel('Name', { exact: true }).press('Enter');
    await expect(page.getByText('Column added')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Waiting on others' })).toBeVisible();

    await page.getByRole('button', { name: 'Waiting on others column options' }).click();
    await page.getByRole('menuitem', { name: 'Rename or set a limit' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Blocked');
    await page.getByLabel('Limit').fill('2');
    await page.getByLabel('Name', { exact: true }).press('Enter');
    await expect(page.getByRole('region', { name: 'Blocked' })).toContainText('0 / 2');

    await page.getByRole('button', { name: 'Blocked column options' }).click();
    await page.getByRole('menuitem', { name: 'Delete column' }).click();
    await page.getByRole('button', { name: 'Delete column' }).click();
    await expect(page.getByText('Column deleted')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Blocked' })).toBeHidden();
  });
});
