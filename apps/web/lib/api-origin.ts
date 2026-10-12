/**
 * Where the browser finds the API.
 *
 * Two ways to run it, chosen by `NEXT_PUBLIC_API_ORIGIN` at build time:
 *
 *  - an address (`http://localhost:4000`, or `https://api.example.com`): the browser talks to the
 *    API directly, across two origins. This is how development runs, and it needs the two names
 *    to share a registrable domain so the session cookie travels between them.
 *  - a path (`/backend`): same-origin mode. The browser only ever talks to the web app, which
 *    forwards `/backend/*` to the API (see `rewrites` in next.config.ts). One name, one
 *    certificate, no cross-site cookie, and it works on a free domain or a tunnel.
 */
const RAW = process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000';

/** What is put in front of a path: an origin, or a path prefix on this site. */
export const API_ORIGIN = RAW;

/** True when the API is reached through this site's own address. */
export const API_IS_SAME_ORIGIN = RAW.startsWith('/');

/**
 * An absolute address, for the one caller (the auth client) that needs one. In same-origin mode it
 * is this site's origin plus the prefix; on the server, where there is no `window`, a placeholder
 * host is used and nothing is sent to it.
 */
export function absoluteApiOrigin(): string {
  if (!API_IS_SAME_ORIGIN) return RAW;
  const site = typeof window === 'undefined' ? 'http://localhost:3000' : window.location.origin;
  return `${site}${RAW}`;
}
