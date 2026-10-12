import { NextResponse, type NextRequest } from 'next/server';

/**
 * Keeps signed-out visitors out of the app shell, and signed-in ones out of the
 * sign-in screen.
 *
 * This is a *routing* check, not an authorisation one. It only looks for the
 * presence of a session cookie — it does not validate it, and it must not be
 * relied on for anything. Every actual authorisation decision happens on the
 * API, against the database, on every request (NFR-007). The worst a forged
 * cookie buys here is seeing an empty shell whose data requests all 401.
 *
 * The point is to avoid the alternative: rendering the dashboard, waiting for
 * a 401, then bouncing to sign-in — which looks broken even when it is correct.
 */

/** Better Auth's cookie, with the `__Secure-` prefix it gains in production. */
const SESSION_COOKIES = ['better-auth.session_token', '__Secure-better-auth.session_token'];

const PUBLIC_ROUTES = ['/sign-in', '/sign-up', '/forgot-password', '/reset-password'];

export function middleware(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;

  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));
  const isPublic = PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );

  if (!hasSession && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/sign-in';
    // Come back to where they were headed once they are in.
    url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  if (hasSession && isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  /*
   * Everything except Next's own assets and the favicon. Listing exclusions
   * rather than inclusions means a new route is protected by default.
   */
  // `backend/` is the API, reached through this site in same-origin mode; it answers for itself.
  matcher: [
    '/((?!backend/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
