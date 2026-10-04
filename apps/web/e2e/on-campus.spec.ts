import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { completeOnboarding } from './helpers';

const API = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/**
 * Step 2.1 exit conditions through the UI (SRS §12.2): a drive is created with
 * eligibility rules, a failed rule is named, an OA event reaches the upcoming
 * list, and correcting a result keeps the history.
 */
test.describe('on-campus drives', () => {
  // Own account per test: the viewport projects run in parallel.
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-up');
    await page.getByLabel('Your name').fill('Campus Student');
    await page.getByLabel('Email').fill(`e2e-campus-${randomUUID().slice(0, 12)}@example.test`);
    await page.getByLabel('Password').fill('playwright-placement-2026');
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.waitForURL('**/onboarding');
    await completeOnboarding(page);

    // The profile the eligibility rules are checked against.
    const res = await page.request.patch(`${API}/me/profile`, {
      data: {
        cgpa: 8,
        cgpaScale: 10,
        branch: 'Computer Science and Engineering',
        graduationYear: 2027,
        activeBacklogs: 0,
      },
    });
    if (!res.ok()) throw new Error(`profile API returned ${res.status()}`);
    await page.goto('/on-campus');
  });

  async function addDrive(
    page: Page,
    company: string,
    rules: { kind: string; value?: string }[] = [],
  ) {
    await page.getByRole('button', { name: 'Add drive', exact: true }).click();
    await page.getByLabel('Company', { exact: true }).fill(company);
    await page.getByLabel('Role', { exact: true }).fill('Associate software engineer');
    for (const [index, rule] of rules.entries()) {
      // Dispatched rather than clicked: on a phone the dialog is taller than the screen, and
      // Playwright's scroll-then-hit-test loop keeps losing the button as the dialog scrolls.
      await page.getByRole('button', { name: 'Add a rule' }).dispatchEvent('click');
      await page.getByLabel(`Rule ${index + 1} kind`).selectOption({ label: rule.kind });
      if (rule.value !== undefined) {
        await page
          .getByLabel(
            new RegExp(
              `^Rule ${index + 1} (at least|branches|years|at most|as the notice|requirement)`,
              'i',
            ),
          )
          .fill(rule.value);
      }
    }
    // Enter submits the form, as it does for a real keyboard user; clicking the footer
    // button is unreliable on a phone-sized dialog under emulation.
    await page.getByLabel('Role', { exact: true }).press('Enter');
    await expect(page.getByText('Drive added')).toBeVisible();
  }

  test('a new student sees a useful empty state, then their first drive', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('On-Campus');
    await expect(page.getByText('Track every company visiting your campus.')).toBeVisible();
    await expect(page.getByText('No drives ahead of you.')).toBeVisible();

    await addDrive(page, 'Epsilon');
    await expect(page.getByRole('link', { name: 'Epsilon' }).first()).toBeVisible();
    // A drive with no rules says so; it is never quietly "eligible".
    await expect(page.getByText('No rules set').first()).toBeVisible();
  });

  test('a student who meets the rules is eligible, and one who fails a rule is told which', async ({
    page,
  }) => {
    await addDrive(page, 'Epsilon', [
      { kind: 'Minimum CGPA', value: '7' },
      { kind: 'Allowed branches', value: 'CSE, IT' },
    ]);
    await addDrive(page, 'Goldman', [{ kind: 'Minimum CGPA', value: '9' }]);

    const epsilon = page.getByRole('row', { name: /Epsilon/ });
    await expect(epsilon.getByText('Eligible', { exact: true })).toBeVisible();

    const goldman = page.getByRole('row', { name: /Goldman/ });
    await expect(goldman.getByText('Not eligible')).toBeVisible();
    // The failed rule is named in the table, not only inside the drive.
    await expect(goldman.getByText('Minimum CGPA 9')).toBeVisible();

    await goldman.getByRole('link', { name: /^View Goldman/ }).click();
    await page.waitForURL('**/on-campus/**');
    await expect(page.getByText('Needs a CGPA of at least 9. Yours is 8.').first()).toBeVisible();
  });

  test('a rule only the student can answer is not counted until they confirm it', async ({
    page,
  }) => {
    await addDrive(page, 'Wipro', [
      { kind: 'Something else', value: 'Must hold a valid passport' },
    ]);
    await expect(
      page.getByRole('row', { name: /Wipro/ }).getByText('Needs your check'),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Wipro' }).first().click();
    await page.getByLabel('I meet this').click();
    await expect(page.getByText('You meet every rule.')).toBeVisible();
  });

  test('an OA reaches the dashboard, a result moves the stage, and a correction keeps history', async ({
    page,
  }) => {
    await addDrive(page, 'Infosys', [{ kind: 'Minimum CGPA', value: '6.5' }]);
    await page.getByRole('link', { name: 'Infosys' }).first().click();
    await page.waitForURL('**/on-campus/**');

    // Registering is the application act on campus.
    const registered = page.getByLabel('I have registered for this drive');
    await registered.click();
    await expect(registered).toBeChecked();

    // Add an online assessment (three steps: open, fill, save).
    await page.getByRole('button', { name: 'Add event' }).first().click();
    await page.getByLabel('Kind').selectOption({ label: 'Online assessment' });
    await page.getByLabel('Where').fill('Lab 3');
    await page.getByRole('button', { name: 'Add event' }).last().click();
    await expect(page.getByText('Event added')).toBeVisible();
    await expect(page.getByText('Lab 3').first()).toBeVisible();

    // Attending moves the application into the assessment stage.
    await page.getByLabel('Attendance for Online assessment').selectOption({ label: 'Attended' });
    await expect(page.getByText('OA / PPT').first()).toBeVisible();

    // Record the result on the stepper.
    await page.getByRole('button', { name: /Online assessment: .*Record a result/ }).click();
    await page.getByLabel('Cleared', { exact: true }).check();
    await page.getByRole('button', { name: 'Record result' }).click();
    await expect(page.getByText('Result recorded')).toBeVisible();
    await expect(page.getByRole('button', { name: /Online assessment: Cleared/ })).toBeVisible();

    // Changing a recorded result is a correction, and says so before it happens.
    await page.getByRole('button', { name: /Online assessment: Cleared/ }).click();
    await expect(page.getByText(/kept as a correction/)).toBeVisible();
    await page.getByLabel('Not cleared').check();
    await page.getByRole('button', { name: 'Record correction' }).click();
    await expect(page.getByText('Correction recorded')).toBeVisible();

    // Both entries are still in the history, the second marked as a correction.
    await expect(page.getByText(/^Online assessment: cleared/)).toBeVisible();
    await expect(page.getByText(/Corrected Online assessment/)).toBeVisible();

    // The OA is on the dashboard's Upcoming list.
    await page.goto('/dashboard');
    await expect(page.locator('#main').getByText('Online assessment').first()).toBeVisible();

    // And the campus counts follow.
    await page.goto('/on-campus');
    const summary = page.getByRole('region', { name: 'Campus summary' });
    await expect(summary).toContainText('Companies');
    await expect(summary).toContainText('1 attempted');
  });

  test('a stage can be added to the process and removed again', async ({ page }) => {
    await addDrive(page, 'Stagey Co');
    await page.getByRole('link', { name: 'Stagey Co' }).first().click();
    await page.waitForURL('**/on-campus/**');

    await page.getByRole('button', { name: 'Add stage' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Group discussion');
    await page.getByRole('button', { name: 'Add stage' }).last().click();
    await expect(page.getByText('Stage added')).toBeVisible();

    const stage = page.getByRole('button', { name: /Group discussion: .*Record a result/ });
    await expect(stage).toBeVisible();

    // A stage with no result yet can be removed; one with a result stays in the history.
    await stage.click();
    await page.getByRole('button', { name: 'Remove this stage' }).click();
    await expect(page.getByText('Stage removed')).toBeVisible();
    await expect(stage).toBeHidden();
  });

  test('a drive can be deleted', async ({ page }) => {
    await addDrive(page, 'Temporary Co');
    await page.getByRole('link', { name: 'Temporary Co' }).first().click();
    await page.getByRole('button', { name: 'Delete drive' }).click();
    await page.getByRole('button', { name: 'Confirm delete' }).click();
    await page.waitForURL('**/on-campus');
    await expect(page.getByText('No drives ahead of you.')).toBeVisible();
  });
});
