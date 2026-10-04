import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import zlib from 'node:zlib';
import type { Readable } from 'node:stream';
import robotsParser from 'robots-parser';
import { deniedHostReason } from '@coldprep/shared';
import { extractPage, sha256 } from './html';
import { isPrivateAddress } from './net-safety';
import type {
  BrowserRenderer,
  FetchOutcome,
  FetchRequest,
  FetchedPage,
  SkipReason,
  SkippedPage,
  WebFetchPort,
} from './types';

export interface HttpWebFetcherOptions {
  /** Identifies ColdPrep to site owners, and is what robots.txt rules are matched against. */
  userAgent?: string;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  /**
   * Allow addresses on private networks. Off. It exists so the end-to-end suites
   * can read a page served from this machine, and is honoured by the worker only
   * when `NODE_ENV=test` as well (see the worker's configuration).
   */
  allowPrivateHosts?: boolean;
  browser?: BrowserRenderer | null;
}

const DEFAULT_UA = 'ColdPrepBot/0.1 (+personal placement tool; reads pages its user asks for)';
const ROBOTS_TOKEN = 'ColdPrepBot';

class Refused extends Error {
  constructor(
    readonly reason: SkipReason,
    readonly detail: string,
  ) {
    super(detail);
  }
}

interface RawResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  finalUrl: string;
}

/**
 * The HTTP implementation of the web-fetch port.
 *
 * Every request, including each redirect hop and `robots.txt` itself, goes
 * through the same gate: http(s) only, a host that is not on the deny list, and
 * an address that is not private. The address check happens when the socket
 * connects, so a name that resolves somewhere private is refused as well.
 */
export class HttpWebFetcher implements WebFetchPort {
  private readonly ua: string;
  private readonly maxBytes: number;
  private readonly timeoutMs: number;
  private readonly maxRedirects: number;
  private readonly allowPrivate: boolean;
  private readonly browser: BrowserRenderer | null;
  private readonly robots = new Map<string, ReturnType<typeof robotsParser> | 'ALLOW' | 'BLOCK'>();

  constructor(options: HttpWebFetcherOptions = {}) {
    this.ua = options.userAgent ?? DEFAULT_UA;
    this.maxBytes = options.maxBytes ?? 2_000_000;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxRedirects = options.maxRedirects ?? 5;
    this.allowPrivate = options.allowPrivateHosts ?? false;
    this.browser = options.browser ?? null;
  }

  async fetch(request: FetchRequest): Promise<FetchOutcome> {
    const retrievedAt = new Date();
    const skipped = (reason: SkipReason, detail: string): SkippedPage => ({
      status: 'skipped',
      url: request.url,
      reason,
      detail,
      retrievedAt,
    });

    try {
      const start = this.gate(request.url);
      await this.assertRobots(start);

      if (request.renderJavaScript) {
        if (!this.browser) {
          return skipped(
            'BROWSER_UNAVAILABLE',
            'This page needs a browser to show its content, and the browser is not installed here.',
          );
        }
        const rendered = await this.browser.render(request.url);
        if (!rendered) {
          return skipped('BROWSER_UNAVAILABLE', 'The page could not be opened in a browser.');
        }
        return this.toPage(request.url, rendered.finalUrl, 200, rendered.html, retrievedAt, true);
      }

      const response = await this.get(request.url, true);
      if (response.status >= 400) {
        return skipped(
          'HTTP_ERROR',
          response.status === 404
            ? 'That page was not found (404).'
            : `The site answered with an error (${response.status}).`,
        );
      }
      const type = String(response.headers['content-type'] ?? '').toLowerCase();
      if (!/(text\/html|application\/xhtml|text\/plain)/.test(type)) {
        return skipped('NOT_HTML', 'That link is not a web page ColdPrep can read.');
      }
      return this.toPage(
        request.url,
        response.finalUrl,
        response.status,
        response.body.toString('utf8'),
        retrievedAt,
        false,
      );
    } catch (error) {
      if (error instanceof Refused) return skipped(error.reason, error.detail);
      return skipped('UNREACHABLE', 'The site could not be reached.');
    }
  }

  private toPage(
    url: string,
    finalUrl: string,
    httpStatus: number,
    html: string,
    retrievedAt: Date,
    rendered: boolean,
  ): FetchedPage {
    const page = extractPage(html, finalUrl);
    return {
      status: 'fetched',
      url,
      finalUrl,
      httpStatus,
      title: page.title,
      text: page.text,
      retrievedAt,
      contentHash: sha256(page.text),
      meta: page.meta,
      rendered,
    };
  }

  // ---- the gate -------------------------------------------------------------

  /** Parses and checks a URL before any request is made. */
  private gate(raw: string): URL {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Refused('HTTP_ERROR', 'That link is not a valid address.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Refused('HOST_NOT_PERMITTED', 'Only web links (http or https) can be read.');
    }
    const denied = deniedHostReason(url.toString());
    if (denied) throw new Refused('HOST_NOT_PERMITTED', denied);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !this.allowPrivate && isPrivateAddress(host)) {
      throw new Refused('HOST_NOT_PERMITTED', 'That address is on a private network.');
    }
    return url;
  }

  // ---- robots.txt -----------------------------------------------------------

  private async assertRobots(url: URL): Promise<void> {
    const origin = url.origin;
    let rules = this.robots.get(origin);
    if (!rules) {
      rules = await this.loadRobots(origin);
      this.robots.set(origin, rules);
    }
    if (rules === 'BLOCK') {
      throw new Refused(
        'ROBOTS_DISALLOWED',
        "The site's robots.txt could not be read, so ColdPrep did not read this page.",
      );
    }
    if (rules !== 'ALLOW' && rules.isAllowed(url.toString(), ROBOTS_TOKEN) === false) {
      throw new Refused(
        'ROBOTS_DISALLOWED',
        'The site asks automated tools not to read this page (robots.txt), so ColdPrep skipped it.',
      );
    }
  }

  /** RFC 9309: no robots file (4xx) means allowed; an unreadable one (5xx, no answer) means do not. */
  private async loadRobots(
    origin: string,
  ): Promise<ReturnType<typeof robotsParser> | 'ALLOW' | 'BLOCK'> {
    try {
      const res = await this.get(`${origin}/robots.txt`, true, 512_000);
      if (res.status >= 500) return 'BLOCK';
      if (res.status >= 400) return 'ALLOW';
      return robotsParser(`${origin}/robots.txt`, res.body.toString('utf8'));
    } catch (error) {
      if (error instanceof Refused && error.reason === 'HOST_NOT_PERMITTED') throw error;
      return 'BLOCK';
    }
  }

  // ---- one GET, following redirects, every hop checked -----------------------

  private async get(
    url: string,
    followRedirects: boolean,
    maxBytes = this.maxBytes,
  ): Promise<RawResponse> {
    let current = url;
    for (let hop = 0; hop <= this.maxRedirects; hop += 1) {
      const target = this.gate(current);
      if (hop > 0) await this.assertRobots(target);
      const response = await this.once(target, maxBytes);
      const location = response.headers.location;
      if (followRedirects && response.status >= 300 && response.status < 400 && location) {
        current = new URL(location, target).toString();
        continue;
      }
      return { ...response, finalUrl: target.toString() };
    }
    throw new Refused('HTTP_ERROR', 'That link redirected too many times.');
  }

  private once(
    url: URL,
    maxBytes: number,
  ): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
    const allowPrivate = this.allowPrivate;
    const lookup = (
      hostname: string,
      options: dns.LookupOptions,
      callback: (err: NodeJS.ErrnoException | null, address: unknown, family?: number) => void,
    ): void => {
      dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err, '', 4);
        const list = addresses as dns.LookupAddress[];
        if (!allowPrivate && list.some((a) => isPrivateAddress(a.address))) {
          return callback(Object.assign(new Error('private address'), { code: 'EPRIVATE' }), '', 4);
        }
        const first = list[0];
        if (!first) return callback(new Error('no address'), '', 4);
        return options.all ? callback(null, list) : callback(null, first.address, first.family);
      });
    };

    return new Promise((resolve, reject) => {
      const client = url.protocol === 'https:' ? https : http;
      const req = client.request(
        url,
        {
          method: 'GET',
          lookup: lookup as never,
          headers: {
            'user-agent': this.ua,
            accept: 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5',
            'accept-encoding': 'gzip, deflate, br',
            'accept-language': 'en',
          },
        },
        (res) => {
          const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
          let stream: Readable = res;
          if (encoding === 'gzip') stream = res.pipe(zlib.createGunzip());
          else if (encoding === 'deflate') stream = res.pipe(zlib.createInflate());
          else if (encoding === 'br') stream = res.pipe(zlib.createBrotliDecompress());

          const chunks: Buffer[] = [];
          let size = 0;
          stream.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              req.destroy();
              reject(new Refused('TOO_LARGE', 'That page is too large to read.'));
              return;
            }
            chunks.push(chunk);
          });
          stream.on('end', () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          );
          stream.on('error', () =>
            reject(new Refused('UNREACHABLE', 'The page could not be read.')),
          );
        },
      );
      req.setTimeout(this.timeoutMs, () => {
        req.destroy();
        reject(new Refused('TIMEOUT', 'The site took too long to answer.'));
      });
      req.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EPRIVATE') {
          reject(new Refused('HOST_NOT_PERMITTED', 'That address is on a private network.'));
        } else {
          reject(new Refused('UNREACHABLE', 'The site could not be reached.'));
        }
      });
      req.end();
    });
  }
}
