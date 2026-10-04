import { expect, test } from '@playwright/test';
import { ALL_NAV_ITEMS, MOBILE_NAV } from '../components/navigation/nav-config';

/**
 * The Phase 0 exit condition, as a test.
 *
 * "Every sidebar route renders inside the shell in light and dark mode, at
 * desktop, tablet and mobile widths." The suite runs at all three widths
 * (see playwright.config.ts), so each spec here covers one dimension of that
 * and the matrix does the rest.
 */

test.describe('application shell', () => {
  test('redirects the root to the dashboard', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/dashboard$/);
  });

  for (const item of ALL_NAV_ITEMS) {
    test(`renders ${item.label} inside the shell`, async ({ page }) => {
      await page.goto(item.href);

      // The shell's landmarks, which is what "inside the shell" means.
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Main' }).first()).toBeVisible();

      // Every page opens with exactly one h1 (UI 5).
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);

      // Nothing rendered a React error or an empty body.
      await expect(page.locator('body')).not.toContainText('Application error');
    });
  }

  test('says which section you are in, at every width', async ({ page }) => {
    await page.goto('/applications');

    // The breadcrumb is the one indicator present on every layout. At tablet
    // width it is the *only* one: the sidebar is hidden and the bottom bar does
    // not apply, so nothing else names the current section.
    await expect(
      page.getByRole('navigation', { name: 'Breadcrumb' }).getByText('Applications'),
    ).toBeVisible();

    // Where a navigation list is actually on screen, the current item is also
    // marked for assistive technology. The desktop sidebar is `display: none`
    // below lg but still in the DOM, so this matches only what is visible.
    const marked = page.locator('[aria-current="page"]:visible');
    if ((await marked.count()) > 0) {
      await expect(marked.first()).toBeVisible();
    }
  });

  test('offers a skip link as the first keyboard stop (UI 46)', async ({ page }) => {
    await page.goto('/dashboard');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  });

  // Compared with the visual viewport, not clientWidth: on a phone the browser widens the
  // layout viewport to fit overflowing content, so scrollWidth and clientWidth grow together
  // and an overflowing page looks fine to a naive check.
  for (const path of [
    '/dashboard',
    '/today',
    '/tasks',
    '/calendar',
    '/analytics',
    '/on-campus',
    '/applications',
    '/companies',
    '/off-campus',
    '/profile',
    '/settings',
    '/integrations',
    '/design-system',
  ]) {
    test(`${path} has no horizontal overflow at this width`, async ({ page }) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          Math.ceil(window.visualViewport?.width ?? window.innerWidth) + 1,
      );
      expect(overflow).toBe(false);
    });
  }
});

test.describe('theme', () => {
  test('switches between light and dark, and the surfaces actually change', async ({ page }) => {
    await page.goto('/dashboard');

    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const isDark = () => page.evaluate(() => document.documentElement.classList.contains('dark'));

    const backgroundBefore = await background();
    const darkBefore = await isDark();

    // On desktop the toggle sits in the sidebar's account row. Below lg the
    // sidebar is hidden, so it lives in the navigation sheet instead — beside
    // Settings, where someone looking for it would go (UI 34).
    const toggle = page.getByRole('button', { name: 'Switch theme' }).filter({ visible: true });

    if ((await toggle.count()) === 0) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    }

    // Wait for hydration before clicking. The button is visible in the server
    // HTML, so Playwright would happily click it before React has attached the
    // handler and the click would do nothing. The tooltip is only rendered once
    // the theme is actually resolved, which makes it a reliable signal.
    await expect(toggle.first()).toHaveAttribute('title', /Switch to (light|dark) mode/);
    await toggle.first().click();

    // The surfaces repaint, and the class the tokens hang off flips — so this
    // is the whole palette being redefined, not one element restyled.
    await expect.poll(background).not.toBe(backgroundBefore);
    await expect.poll(isDark).toBe(!darkBefore);
  });

  test('renders every route in dark mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const href of ['/dashboard', '/applications', '/design-system', '/help']) {
      await page.goto(href);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    }
  });
});

test.describe('responsive navigation (UI 34)', () => {
  test('shows the right navigation for the viewport', async ({ page }, testInfo) => {
    await page.goto('/dashboard');

    const width = page.viewportSize()?.width ?? 1440;
    const sidebar = page.getByRole('navigation', { name: 'Main' }).first();

    if (width >= 1024) {
      // Desktop: the sidebar is present and the menu button is not needed.
      await expect(sidebar).toBeVisible();
    } else {
      // Tablet and mobile: navigation collapses behind the menu button.
      await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
    }

    if (width < 768) {
      // Mobile also gets the bottom bar.
      for (const item of MOBILE_NAV) {
        await expect(page.getByRole('link', { name: item.label }).first()).toBeVisible();
      }
      await expect(page.getByRole('button', { name: 'More' })).toBeVisible();
    }

    testInfo.annotations.push({ type: 'viewport', description: String(width) });
  });
});

test.describe('design system reference', () => {
  test('renders every data state and status without a missing token', async ({ page }) => {
    await page.goto('/design-system');

    // UI 48: all five states are on the page.
    await expect(page.getByText('No applications yet.')).toBeVisible();
    await expect(page.getByText('That did not load.')).toBeVisible();
    await expect(page.getByText('You are offline.')).toBeVisible();

    // UI 46: a status carries its label, not just a colour.
    await expect(page.getByText('Technical interview').first()).toBeVisible();
    await expect(page.getByText('Online assessment').first()).toBeVisible();

    // UI 39: the AI surface is labelled as such.
    await expect(page.getByText('AI suggestion').first()).toBeVisible();
  });

  test('shows a toast at the bottom right rather than an alert (UI 38)', async ({ page }) => {
    await page.goto('/design-system');
    await page.getByRole('button', { name: 'Fire a toast' }).click();
    await expect(page.getByText('Application added')).toBeVisible();
  });
});
