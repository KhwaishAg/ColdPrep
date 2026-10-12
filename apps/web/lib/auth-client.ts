'use client';

import { createAuthClient } from 'better-auth/react';
import { twoFactorClient } from 'better-auth/client/plugins';
import { absoluteApiOrigin } from './api-origin';

/**
 * The browser's half of authentication (FR-001).
 *
 * Points at the API rather than a Next route: the session cookie is issued and
 * validated in one place, so there is no second copy of auth logic to keep in
 * step. `credentials: 'include'` is what carries it across the two origins.
 */
export const authClient = createAuthClient({
  baseURL: `${absoluteApiOrigin()}/auth`,
  plugins: [twoFactorClient()],
  fetchOptions: { credentials: 'include' },
});

export const { signIn, signUp, signOut, useSession, twoFactor } = authClient;

/**
 * Turns an auth error into something worth reading (UI §40).
 *
 * Deliberately vague about *which* half of a credential pair was wrong — saying
 * "no account with that email" confirms to anyone asking which addresses are
 * registered here.
 */
export function authErrorMessage(code: string | undefined, fallback?: string): string {
  const messages: Record<string, string> = {
    INVALID_EMAIL_OR_PASSWORD: 'That email and password do not match.',
    USER_ALREADY_EXISTS: 'There is already an account with that email. Try signing in.',
    PASSWORD_TOO_SHORT: 'Use at least 8 characters.',
    INVALID_TOKEN: 'That link has expired. Ask for a new one.',
  };
  // A pause on one account says how long it will last; the address limits say nothing more than this.
  if (code === 'TOO_MANY_REQUESTS')
    return fallback || 'Too many attempts. Wait a minute and try again.';
  return (code && messages[code]) || fallback || 'That did not work. Try again.';
}
