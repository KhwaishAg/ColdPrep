import { betterAuth } from 'better-auth';
import { prismaAdapter } from '@better-auth/prisma-adapter';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import {
  SIGN_IN_FAILURE_WINDOW_MS,
  passwordProblem,
  signInPause,
  type AuditAction,
} from '@coldprep/shared';
import type { PrismaClient } from '@coldprep/db';
import { createSystemMailer, type SystemMailer } from '@coldprep/integrations';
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

export function createAuth(
  prisma: PrismaClient,
  mailer: SystemMailer = createSystemMailer({
    url: env().SYSTEM_MAIL_URL,
    from: env().SYSTEM_MAIL_FROM,
  }),
) {
  const config = env();

  /*
   * One link, to the address on the account. Not awaited: the answer to "forgot password" must
   * take as long for an address with no account as for one with, or the time tells a stranger
   * which addresses are registered. A failure is logged without the address or the link.
   */
  /** Through the web address, when the API is only reachable behind a path on it. */
  const publicLink = (url: string): string =>
    config.API_PUBLIC_PATH ? url.replace('/auth/', `${config.API_PUBLIC_PATH}/auth/`) : url;

  const deliver = (to: string, subject: string, text: string, url: string): void => {
    if (!mailer.configured) {
      if (config.NODE_ENV === 'development') console.warn('[auth] %s for %s: %s', subject, to, url);
      return;
    }
    mailer.send({ to, subject, text }).catch((error: unknown) => {
      console.warn('[auth] could not send the %s email: %s', subject, (error as Error).message);
    });
  };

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
      sendResetPassword: ({ user, url }) => {
        deliver(
          user.email,
          'Reset your ColdPrep password',
          `Someone asked to reset the password for the ColdPrep account with this address.

Open this link within the hour to choose a new one:
${publicLink(url)}

If it was not you, ignore this message; nothing changes and the link stops working.`,
          url,
        );
        return Promise.resolve();
      },
    },

    emailVerification: {
      sendOnSignUp: false,
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) => {
        deliver(
          user.email,
          'Confirm your ColdPrep email',
          `Open this link to confirm the address for your ColdPrep account:
${publicLink(url)}

If you did not create one, ignore this message.`,
          url,
        );
        return Promise.resolve();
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
     * SRS 8.1 (account takeover). Two controls that sit in front of the credentials.
     *
     * 1. A password a guesser would try first is refused at sign-up, reset and change, whatever
     *    the form said. Breached-password databases are not consulted: that would send every new
     *    password's hash prefix to a third party, and a short list of the most common ones
     *    stops the same people for free (see `passwordProblem`).
     * 2. Ten failed sign-ins for one email in fifteen minutes pause sign-in for that email. It is
     *    per account and not per address because a campus shares one address (see the note on
     *    the address limits below), and it applies to an email with no account the same as to
     *    one with, so it cannot be used to find out who is registered.
     */
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const body = (ctx.body ?? {}) as Record<string, unknown>;

        if (ctx.path === '/sign-in/email') {
          const email = emailOf(body.email);
          if (!email) return;
          const failures = await prisma.authFailure.findMany({
            where: { email, createdAt: { gte: new Date(Date.now() - SIGN_IN_FAILURE_WINDOW_MS) } },
            select: { createdAt: true },
          });
          const pause = signInPause(
            failures.map((f) => f.createdAt),
            new Date(),
          );
          if (pause.paused) {
            const minutes = Math.max(1, Math.ceil(pause.retryAfterSeconds / 60));
            await pauseAudit(prisma, email);
            throw new APIError('TOO_MANY_REQUESTS', {
              message: `Too many sign-in attempts for this account. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
            });
          }
          return;
        }

        if (
          ['/sign-up/email', '/reset-password', '/change-password', '/set-password'].includes(
            ctx.path,
          )
        ) {
          const password = typeof body.password === 'string' ? body.password : body.newPassword;
          if (typeof password !== 'string') return;
          const problem = passwordProblem(password, {
            email: typeof body.email === 'string' ? body.email : null,
            name: typeof body.name === 'string' ? body.name : null,
          });
          if (problem) throw new APIError('BAD_REQUEST', { message: problem });
        }
      }),

      after: createAuthMiddleware(async (ctx) => {
        const body = (ctx.body ?? {}) as Record<string, unknown>;

        if (ctx.path === '/sign-in/email') {
          const email = emailOf(body.email);
          if (!email) return;
          const returned = ctx.context.returned;
          if (returned instanceof APIError) {
            // A refusal for being paused is not another guess, or the pause would never end.
            if (returned.status === 'TOO_MANY_REQUESTS') return;
            await recordFailure(prisma, email, ctx.request?.headers.get('x-forwarded-for') ?? null);
          } else {
            await prisma.authFailure.deleteMany({ where: { email } });
          }
          return;
        }

        if (
          [
            '/two-factor/enable',
            '/two-factor/disable',
            '/revoke-other-sessions',
            '/revoke-sessions',
          ].includes(ctx.path) &&
          !(ctx.context.returned instanceof APIError)
        ) {
          const userId = ctx.context.session?.user.id ?? ctx.context.newSession?.user.id;
          if (userId) {
            await recordAudit(prisma, {
              userId,
              action: ctx.path.startsWith('/two-factor') ? 'AUTH_MFA_CHANGED' : 'SESSIONS_REVOKED',
              entityType: 'User',
              entityId: userId,
              metadata: ctx.path.startsWith('/two-factor')
                ? { enabled: ctx.path.endsWith('/enable') }
                : {},
            });
          }
          return;
        }

        if (
          ['/change-password', '/reset-password'].includes(ctx.path) &&
          !(ctx.context.returned instanceof APIError)
        ) {
          const userId = ctx.context.session?.user.id ?? ctx.context.newSession?.user.id;
          if (userId) {
            await recordAudit(prisma, {
              userId,
              action:
                ctx.path === '/reset-password' ? 'AUTH_PASSWORD_RESET' : 'AUTH_PASSWORD_CHANGED',
              entityType: 'User',
              entityId: userId,
            });
          }
        }
      }),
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
    action: AuditAction;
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

const emailOf = (value: unknown): string | null =>
  typeof value === 'string' && value.includes('@')
    ? value.trim().toLowerCase().slice(0, 320)
    : null;

/** One failed sign-in, kept for the window, and audited when the email belongs to an account. */
async function recordFailure(
  prisma: PrismaClient,
  email: string,
  ipAddress: string | null,
): Promise<void> {
  try {
    await prisma.authFailure.create({
      data: { email, ipAddress: ipAddress?.split(',')[0]?.trim().slice(0, 64) ?? null },
    });
    // Old rows have no use once the window has passed.
    await prisma.authFailure.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60_000) } },
    });
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (user) {
      await recordAudit(prisma, {
        userId: user.id,
        action: 'AUTH_SIGN_IN_FAILED',
        entityType: 'User',
        entityId: user.id,
      });
    }
  } catch {
    // Not being able to count a failure must not turn into a different error for the student.
  }
}

/** Says in the account's own history that sign-in was paused, once per window. */
async function pauseAudit(prisma: PrismaClient, email: string): Promise<void> {
  try {
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) return;
    const recent = await prisma.auditEvent.findFirst({
      where: {
        userId: user.id,
        action: 'AUTH_SIGN_IN_PAUSED',
        createdAt: { gte: new Date(Date.now() - SIGN_IN_FAILURE_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (recent) return;
    await recordAudit(prisma, {
      userId: user.id,
      action: 'AUTH_SIGN_IN_PAUSED',
      entityType: 'User',
      entityId: user.id,
    });
  } catch {
    // As above.
  }
}
