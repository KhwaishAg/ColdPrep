import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/**
 * Encryption for OAuth tokens at rest (NFR-006).
 *
 * AES-256-GCM, a fresh random IV per value, and the *purpose* ("oauth:access",
 * "oauth:refresh") bound in as additional authenticated data — so an access token
 * cannot be swapped into a refresh-token column and decrypt cleanly. The key
 * version is stored beside each value, which is what makes a key rotation a
 * background re-encryption instead of an outage.
 *
 * Nothing here logs, and a decryption failure carries no key or value material.
 */

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

export class TokenCipher {
  private readonly keys: ReadonlyMap<number, Buffer>;

  constructor(
    keys: Readonly<Record<number, Buffer>>,
    readonly currentVersion: number,
  ) {
    this.keys = new Map(Object.entries(keys).map(([version, key]) => [Number(version), key]));
    const current = this.keys.get(currentVersion);
    if (!current || current.length !== 32) {
      throw new Error('The current encryption key must be 32 bytes.');
    }
  }

  /** From the `ENCRYPTION_KEY` environment variable: 32 bytes, base64. */
  static fromBase64(base64Key: string, version = 1): TokenCipher {
    return new TokenCipher({ [version]: Buffer.from(base64Key, 'base64') }, version);
  }

  encrypt(plain: string, purpose: string): { value: string; keyVersion: number } {
    const key = this.keys.get(this.currentVersion) as Buffer;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    cipher.setAAD(Buffer.from(purpose));
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      value: [iv, tag, body].map((b) => b.toString('base64url')).join('.'),
      keyVersion: this.currentVersion,
    };
  }

  decrypt(value: string, keyVersion: number, purpose: string): string {
    const key = this.keys.get(keyVersion);
    if (!key) throw new Error('That value was encrypted with a key that is no longer available.');
    const [iv, tag, body] = value.split('.').map((part) => Buffer.from(part, 'base64url'));
    if (!iv || !tag || !body) throw new Error('That value is not in the expected format.');
    try {
      const decipher = createDecipheriv(ALGORITHM, key, iv);
      decipher.setAAD(Buffer.from(purpose));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    } catch {
      // Wrong key, wrong purpose or tampering all look the same, deliberately.
      throw new Error('That value could not be decrypted.');
    }
  }
}

// ---- OAuth state -------------------------------------------------------------

export interface OAuthState {
  /** The ColdPrep user the flow belongs to. */
  readonly uid: string;
  readonly provider: string;
  readonly capability: string;
  readonly nonce: string;
  /** Epoch milliseconds. */
  readonly exp: number;
}

/**
 * Signs and checks the `state` parameter of an OAuth round trip.
 *
 * The callback arrives from the provider's redirect, so it has to prove it
 * belongs to the flow this student started: the state names the user and the
 * provider, expires after ten minutes, and is signed with a key derived from the
 * encryption key (never the key itself).
 */
export class OAuthStateSigner {
  private readonly key: Buffer;

  constructor(base64Key: string) {
    this.key = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(base64Key, 'base64'),
        Buffer.alloc(0),
        'coldprep oauth state',
        32,
      ),
    );
  }

  sign(input: Omit<OAuthState, 'nonce' | 'exp'>, ttlMs = 10 * 60 * 1000, now = Date.now()): string {
    const state: OAuthState = {
      ...input,
      nonce: randomBytes(12).toString('base64url'),
      exp: now + ttlMs,
    };
    const payload = Buffer.from(JSON.stringify(state)).toString('base64url');
    return `${payload}.${this.mac(payload)}`;
  }

  /** Returns the state, or `null` when it is forged, malformed or expired. */
  verify(token: string, now = Date.now()): OAuthState | null {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return null;
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const state = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as OAuthState;
      return state.exp > now ? state : null;
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}

// ---- send confirmation ---------------------------------------------------------

export interface SendConfirmationClaims {
  /** The student who confirmed. */
  readonly uid: string;
  readonly outreachId: string;
  readonly version: number;
  /** Hash of the recipient, subject and text that were on screen when they confirmed. */
  readonly hash: string;
  readonly nonce: string;
  readonly exp: number;
}

/**
 * The proof that a student confirmed *this* email (FR-026).
 *
 * "Explicit confirmation immediately before sending" means the send has to be tied to
 * what the student actually saw. The token names the student, the draft, its version and
 * a hash of the recipient, subject and text, and it expires. Change one word, or wait
 * too long, and it no longer counts, so a stale tab or a replayed request cannot send
 * anything. Keyed from the encryption key by a separate derivation, so it can never be
 * confused with an OAuth state.
 */
export class SendConfirmationSigner {
  private readonly key: Buffer;

  constructor(base64Key: string) {
    this.key = Buffer.from(
      hkdfSync(
        'sha256',
        Buffer.from(base64Key, 'base64'),
        Buffer.alloc(0),
        'coldprep send confirmation',
        32,
      ),
    );
  }

  sign(
    input: Omit<SendConfirmationClaims, 'nonce' | 'exp'>,
    ttlMs: number,
    now = Date.now(),
  ): string {
    const claims: SendConfirmationClaims = {
      ...input,
      nonce: randomBytes(12).toString('base64url'),
      exp: now + ttlMs,
    };
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    return `${payload}.${this.mac(payload)}`;
  }

  verify(token: string, now = Date.now()): SendConfirmationClaims | null {
    const [payload, signature] = token.split('.');
    if (!payload || !signature) return null;
    const expected = Buffer.from(this.mac(payload));
    const given = Buffer.from(signature);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
    try {
      const claims = JSON.parse(
        Buffer.from(payload, 'base64url').toString('utf8'),
      ) as SendConfirmationClaims;
      return claims.exp > now ? claims : null;
    } catch {
      return null;
    }
  }

  private mac(payload: string): string {
    return createHmac('sha256', this.key).update(payload).digest('base64url');
  }
}
