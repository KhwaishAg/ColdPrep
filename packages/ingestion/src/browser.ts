import dns from 'node:dns/promises';
import net from 'node:net';
import { deniedHostReason } from '@coldprep/shared';
import { isPrivateAddress } from './net-safety';
import type { BrowserRenderer } from './types';

/**
 * Renders JavaScript-heavy pages in a headless browser (SRS 6.5).
 *
 * Optional by design: `playwright-core` and a browser build are free but large,
 * so they are not required. When either is missing, `render` answers null and the
 * caller reports that the page needs a browser, rather than failing the run.
 *
 * The page's sub-requests are checked as the plain fetcher's are: http(s) only,
 * not a denied host, not a private address. Images, media, fonts and stylesheets
 * are not loaded at all, since only the text is wanted.
 */

interface PwRoute {
  request(): { url(): string; resourceType(): string };
  abort(): Promise<void>;
  continue(): Promise<void>;
}
interface PwPage {
  route(pattern: string, handler: (route: PwRoute) => Promise<void>): Promise<void>;
  goto(url: string, options: { timeout: number; waitUntil: string }): Promise<unknown>;
  waitForLoadState(state: string, options: { timeout: number }): Promise<void>;
  content(): Promise<string>;
  url(): string;
}
interface PwBrowser {
  newContext(options: { userAgent: string; javaScriptEnabled: boolean }): Promise<{
    newPage(): Promise<PwPage>;
    close(): Promise<void>;
  }>;
  close(): Promise<void>;
}

export class PlaywrightRenderer implements BrowserRenderer {
  private browser: PwBrowser | null = null;
  private failed = false;

  constructor(
    private readonly userAgent: string,
    private readonly allowPrivateHosts = false,
    private readonly timeoutMs = 20_000,
  ) {}

  private async launch(): Promise<PwBrowser | null> {
    if (this.browser) return this.browser;
    if (this.failed) return null;
    try {
      const moduleName = 'playwright-core';
      const pw = (await import(moduleName)) as {
        chromium: { launch(options: { headless: boolean }): Promise<PwBrowser> };
      };
      this.browser = await pw.chromium.launch({ headless: true });
      return this.browser;
    } catch {
      this.failed = true;
      return null;
    }
  }

  private async permitted(url: string): Promise<boolean> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (deniedHostReason(url)) return false;
    if (this.allowPrivateHosts) return true;
    const host = parsed.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) return !isPrivateAddress(host);
    try {
      const addresses = await dns.lookup(host, { all: true });
      return addresses.length > 0 && !addresses.some((a) => isPrivateAddress(a.address));
    } catch {
      return false;
    }
  }

  async render(url: string): Promise<{ html: string; finalUrl: string } | null> {
    const browser = await this.launch();
    if (!browser) return null;
    const context = await browser.newContext({
      userAgent: this.userAgent,
      javaScriptEnabled: true,
    });
    try {
      const page = await context.newPage();
      await page.route('**/*', async (route) => {
        const req = route.request();
        const skip = ['image', 'media', 'font', 'stylesheet'].includes(req.resourceType());
        if (skip || !(await this.permitted(req.url()))) await route.abort();
        else await route.continue();
      });
      await page.goto(url, { timeout: this.timeoutMs, waitUntil: 'domcontentloaded' });
      await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
      return { html: await page.content(), finalUrl: page.url() };
    } catch {
      return null;
    } finally {
      await context.close().catch(() => undefined);
    }
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => undefined);
    this.browser = null;
  }
}
