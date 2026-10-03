import { betterAuth } from 'better-auth';
import { prismaAdapter } from '@better-auth/prisma-adapter';
import { twoFactor } from 'better-auth/plugins';
import type { PrismaClient } from '@coldprep/db';
import { env } from '../config/config.module';

/**
 * Authentication (FR-001, SRS §8.2).
 *
 * Better Auth owns sessions, password hashing and the recovery flow. It is
 * configured here and mounted as a handler in `auth.controller.ts`; nothing
 * else in the application talks to it directly — the rest of the API sees a
 * resolved `req.user` and nothing more.
 *
 * The Prisma models it needs already exist (`User`, `Session`, `Account`,
 * `Verification`, `TwoFactor`), so this adds no migration. `Account` holds
 * sign-in credentials only: provider tokens for Gmail, Graph and calendar live
 * in `ConnectedAccount`, encrypted (NFR-006, decision D-001).
 */
export type AuthInstance = ReturnType<typeof createAuth>;

export function createAuth(prisma: PrismaClient) {
  const config = env();

  return betterAuth({
    appName: 'ColdPrep',
    secret: config.BETTER_AUTH_SECRET,
    baseURL: config.BETTER_AUTH_URL,
    /** The handler is mounted under this prefix. */
    basePath: '/auth',

    database: prismaAdapter(prisma, { provider: 'postgresql' }),

    emailAndPassword: {
      enabled: true,
      /*
       * Eight is the floor rather than a composition rule. Length beats
       * character classes, and a rule the student works around with "Pass@123"
       * buys nothing. Breached-password checking belongs in step 6.1.
       */
      minPasswordLength: 8,
      maxPasswordLength: 128,
      /*
       * FR-001 account recovery. The link is deliberately short-lived: it is a
       * bearer token for the account.
       */
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ user, url }) => {
        // Delivery arrives with the mail adapter in step 4.1. Until then the
        // link is logged so recovery is testable locally — never the token on
        // its own, and never in production.
        if (config.NODE_ENV === 'development') {
          console.warn('[auth] password reset for %s: %s', user.email, url);
        }
      },
    },

    emailVerification: {
      sendOnSignUp: false,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        if (config.NODE_ENV === 'development') {
          console.warn('[auth] verify %s: %s', user.email, url);
        }
      },
    },

    session: {
      /*
       * SRS §8.2 requires session expiry. Seven days with a daily sliding
       * refresh: long enough that a student is not signed out mid-season,
       * short enough that an abandoned session on a shared lab machine does
       * not live forever.
       */
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
      /*
       * The session cookie cache is deliberately off.
       *
       * It would save a query per request by trusting a signed copy of the
       * session in the cookie — but that copy stays valid for its lifetime even
       * after sign-out, so a cookie captured from a shared lab machine keeps
       * working for minutes after the student thinks they have left. Signing
       * out has to mean signed out *now*.
       *
       * The cost is one indexed lookup per request, which is well inside
       * NFR-001.
       */
      cookieCache: { enabled: false },
    },

    /*
     * SRS §8.2: optional MFA. Off until the student turns it on in Settings;
     * the secret and backup codes are stored encrypted by the plugin.
     */
    plugins: [twoFactor({ issuer: 'ColdPrep' })],

    /*
     * CSRF. Better Auth validates the request origin against this list, which
     * is the defence that matters for a cookie session: a form posted from
     * another site carries the cookie but not a trusted origin.
     */
    trustedOrigins: [...config.WEB_ORIGIN, config.API_ORIGIN],

    advanced: {
      useSecureCookies: config.NODE_ENV === 'production',
      defaultCookieAttributes: {
        httpOnly: true,
        // `lax` is correct here: the web app and the API share a site in both
        // development (localhost, different ports) and production (subdomains
        // of one domain), and `lax` still blocks cross-site form posts.
        sameSite: 'lax',
      },
    },

    /*
     * SRS §8.2: rate limiting on authentication. Better Auth's own limiter
     * runs in addition to the global throttler, and is tighter on the two
     * endpoints worth attacking.
     */
    rateLimit: {
      /*
       * Off under NODE_ENV=test. The authorisation tests sign several accounts
       * up per run, and a one-hour sign-up window would make the suite pass
       * once and then fail for an hour. The limiter itself is exercised in the
       * security tests in step 6.2.
       */
      enabled: config.NODE_ENV !== 'test',
      window: 60,
      max: 120,
      /*
       * These limits are per IP, and that is the constraint that shapes them.
       *
       * ColdPrep's users are college students, and a campus sits behind one
       * NAT: hundreds of people share an address. A limit tuned for one
       * attacker — five sign-ins a minute, five sign-ups an hour — would lock
       * out a whole college during placement season, which is both a worse
       * outcome than the attack and far more likely.
       *
       * So these are set to stop *runaway automation* rather than targeted
       * guessing. The right control for guessing is per-account throttling and
       * lockout, which is a different mechanism and belongs with the threat
       * review in step 6.1; the two-factor table already carries the columns
       * for it.
       */
      customRules: {
        '/sign-in/email': { window: 60, max: 30 },
        '/sign-up/email': { window: 60 * 60, max: 30 },
        '/forget-password': { window: 60 * 60, max: 15 },
        '/request-password-reset': { window: 60 * 60, max: 15 },
        '/reset-password': { window: 60 * 60, max: 15 },
        '/two-factor/verify-totp': { window: 60, max: 20 },
      },
    },

    user: {
      // Deleting an account is a Settings flow with its own confirmation and
      // data export (step 6.1), not something the auth layer does on request.
      deleteUser: { enabled: false },
    },

    /*
     * SRS §8.2 requires an audit entry for sensitive operations, and signing in
     * is the first one. Hooking the session row rather than the route means a
     * session created by any future method — a social provider, a magic link —
     * is audited without remembering to add it.
     *
     * Writes here never throw: an audit failure must not turn a successful
     * sign-in into an error the student would retry.
     */
    databaseHooks: {
      session: {
        create: {
          after: async (session) => {
            await recordAudit(prisma, {
              userId: session.userId,
              action: 'AUTH_SIGN_IN',
              entityType: 'Session',
              entityId: session.id,
              ipAddress: session.ipAddress ?? null,
              userAgent: session.userAgent ?? null,
            });
          },
        },
      },
      user: {
        create: {
          after: async (user) => {
            await recordAudit(prisma, {
              userId: user.id,
              action: 'AUTH_SIGN_IN',
              entityType: 'User',
              entityId: user.id,
              metadata: { event: 'account_created' },
            });
          },
        },
      },
    },
  });
}

/**
 * Writes an audit row from inside the auth layer.
 *
 * Deliberately standalone rather than reaching for `AuditService`: Better Auth
 * is configured before the Nest container exists, so there is no injector to
 * pull from here. It mirrors the service's one rule — never throw.
 */
async function recordAudit(
  prisma: PrismaClient,
  entry: {
    userId: string;
    action: 'AUTH_SIGN_IN' | 'AUTH_SIGN_OUT' | 'AUTH_PASSWORD_RESET' | 'AUTH_MFA_CHANGED';
    entityType: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
    userAgent?: string | null;
  },
): Promise<void> {
  try {
    await prisma.auditEvent.create({
      data: {
        userId: entry.userId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: (entry.metadata ?? {}) as never,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
      },
    });
  } catch {
    // An unaudited sign-in is better than a failed one.
  }
}
