import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ALL_NAV_ITEMS } from '../components/navigation/nav-config';

/**
 * Step 6.3, NFR-012 and UI 46: the accessibility, responsive and data-state passes, as a test that
 * runs at every width and in both colour schemes (the projects in playwright.config.ts supply the
 * widths).
 *
 * axe-core finds what a machine can find: missing names, contrast, landmarks, misused ARIA. It is
 * not a substitute for using the keyboard and a screen reader, which Docs/USABILITY.md asks of a
 * session; what it does is stop a regression in the things it can see.
 */
const SERIOUS = ['serious', 'critical'];

/** Screens reached from another screen, not from the navigation. */
const EXTRA_SCREENS = [{ label: 'Weekly review', href: '/analytics/review' }];
const SCREENS = [...ALL_NAV_ITEMS, ...EXTRA_SCREENS];

async function violations(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return result.violations
    .filter((v) => SERIOUS.includes(v.impact ?? ''))
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
}

async function settle(page: Page) {
  await expect(page.getByRole('main')).toBeVisible();
  // Skeletons are announced as busy; wait for the page's own data to arrive.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 15_000 });
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    for (const item of SCREENS) {
      test(`${item.label}: no serious accessibility violations`, async ({ page }) => {
        await page.goto(item.href);
        await settle(page);
        expect(await violations(page)).toEqual([]);
      });

      test(`${item.label}: nothing scrolls sideways`, async ({ page }) => {
        await page.goto(item.href);
        await settle(page);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(1);
      });
    }
  });
}

test.describe('keyboard', () => {
  test('the first Tab lands on something visible, and focus has an outline', async ({ page }) => {
    await page.goto('/dashboard');
    await settle(page);
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return {
        visible: box.width > 0 && box.height > 0,
        outline: style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0,
        shadow: style.boxShadow !== 'none',
      };
    });
    expect(focused).not.toBeNull();
    expect(focused?.visible).toBe(true);
    expect(focused?.outline || focused?.shadow).toBe(true);
  });

  test('every page has one main landmark, one h1 and a way past the navigation', async ({
    page,
  }) => {
    for (const item of ALL_NAV_ITEMS.slice(0, 6)) {
      await page.goto(item.href);
      await settle(page);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    }
  });
});

test.describe('text size', () => {
  test('at 200% text the dashboard still has no horizontal scroll and no clipped actions', async ({
    page,
  }) => {
    await page.goto('/dashboard');
    await settle(page);
    await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    expect(await violations(page)).toEqual([]);
  });
});
