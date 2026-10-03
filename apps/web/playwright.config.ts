import { defineConfig, devices } from '@playwright/test';

/**
 * UI 34 and UI 48 both have to hold at more than one width, so the suite runs
 * the same specs at desktop, tablet and mobile sizes rather than testing a
 * single viewport and assuming the rest.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],

  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:3000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  /*
   * Three viewports, one engine.
   *
   * UI 34 defines three layouts, so each gets a project. All three run on
   * Chromium: what is under test here is the layout at a width, not engine
   * behaviour, and one browser download keeps CI quick. Cross-browser
   * coverage belongs with the full accessibility and responsive passes in
   * step 6.3.
   */
  projects: [
    // Widths are chosen to land inside each band the shell defines, not from a
    // device name: a "tablet" preset is often 1100px+, which is the desktop
    // layout, and would quietly test the wrong thing.
    {
      name: 'desktop', // lg and up: sidebar always visible
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet', // md: sidebar collapses, no bottom bar
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 834, height: 1112 },
        hasTouch: true,
        isMobile: false,
      },
    },
    { name: 'mobile', use: { ...devices['Pixel 7'] } }, // below md: bottom bar
  ],

  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
