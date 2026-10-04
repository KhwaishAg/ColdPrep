import { defineConfig, devices } from '@playwright/test';
import { STORAGE_STATE } from './e2e/storage-state';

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
    // Signs an account up once and saves the session for everything else.
    { name: 'setup', testMatch: /auth\.setup\.ts/ },

    {
      name: 'desktop', // lg and up: sidebar always visible
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        storageState: STORAGE_STATE,
      },
      dependencies: ['setup'],
      testIgnore: /(auth|onboarding)\.spec\.ts/,
    },
    {
      name: 'tablet', // md: sidebar collapses, no bottom bar
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 834, height: 1112 },
        hasTouch: true,
        isMobile: false,
        storageState: STORAGE_STATE,
      },
      dependencies: ['setup'],
      testIgnore: /(auth|onboarding)\.spec\.ts/,
    },
    {
      name: 'mobile', // below md: bottom bar
      use: { ...devices['Pixel 7'], storageState: STORAGE_STATE },
      dependencies: ['setup'],
      testIgnore: /(auth|onboarding)\.spec\.ts/,
    },

    // The signed-out screens, which must run without a session.
    {
      name: 'anonymous',
      testMatch: /(auth|onboarding)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],

  webServer: [
    {
      // CI serves the production build: it is faster, and it catches what dev mode hides
      // (a page that cannot be prerendered, say). Locally, dev is fine.
      command: process.env.CI ? 'pnpm start' : 'pnpm dev',
      url: 'http://localhost:3000',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    // A fake company site and a fake model for the whole-path ingestion specs (step 3.1).
    // Only started when those specs will run, which also needs the worker pointed at them.
    ...(process.env.E2E_INGESTION_STACK === 'true'
      ? [
          {
            command: 'node e2e/support/fixture-server.mjs',
            url: 'http://127.0.0.1:4011/robots.txt',
            reuseExistingServer: true,
            timeout: 30_000,
          },
        ]
      : []),
  ],
});
