import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { OAuthStateSigner, TokenCipher } from './crypto';

const key = () => randomBytes(32).toString('base64');

describe('TokenCipher (NFR-006)', () => {
  const cipher = TokenCipher.fromBase64(key());

  it('round-trips a token, and never stores it in the clear', () => {
    const { value, keyVersion } = cipher.encrypt('ya29.secret-access-token', 'oauth:access');
    expect(value).not.toContain('secret-access-token');
    expect(cipher.decrypt(value, keyVersion, 'oauth:access')).toBe('ya29.secret-access-token');
  });

  it('uses a fresh IV, so the same token never encrypts the same way twice', () => {
    const a = cipher.encrypt('same', 'oauth:access').value;
    const b = cipher.encrypt('same', 'oauth:access').value;
    expect(a).not.toBe(b);
  });

  it('refuses a value presented for a different purpose', () => {
    const { value, keyVersion } = cipher.encrypt('token', 'oauth:access');
    expect(() => cipher.decrypt(value, keyVersion, 'oauth:refresh')).toThrow(
      /could not be decrypted/,
    );
  });

  it('refuses a tampered value and a different key', () => {
    const { value, keyVersion } = cipher.encrypt('token', 'oauth:access');
    const [iv, tag, body] = value.split('.');
    const flipped = `${iv}.${tag}.${Buffer.from('x' + body).toString('base64url')}`;
    expect(() => cipher.decrypt(flipped, keyVersion, 'oauth:access')).toThrow();
    const other = TokenCipher.fromBase64(key());
    expect(() => other.decrypt(value, keyVersion, 'oauth:access')).toThrow();
  });

  it('keeps old key versions readable, which is what makes rotation safe', () => {
    const oldKey = randomBytes(32);
    const newKey = randomBytes(32);
    const v1 = new TokenCipher({ 1: oldKey }, 1).encrypt('token', 'oauth:access');
    const rotated = new TokenCipher({ 1: oldKey, 2: newKey }, 2);
    expect(rotated.decrypt(v1.value, 1, 'oauth:access')).toBe('token');
    expect(rotated.encrypt('token', 'oauth:access').keyVersion).toBe(2);
  });

  it('rejects a key of the wrong length', () => {
    expect(() => TokenCipher.fromBase64(randomBytes(16).toString('base64'))).toThrow(/32 bytes/);
  });
});

describe('OAuthStateSigner', () => {
  const signer = new OAuthStateSigner(key());

  it('accepts a state it signed, and says whose it is', () => {
    const token = signer.sign({ uid: 'user-1', provider: 'GOOGLE', capability: 'CALENDAR' });
    expect(signer.verify(token)).toMatchObject({ uid: 'user-1', provider: 'GOOGLE' });
  });

  it('rejects an expired state', () => {
    const token = signer.sign({ uid: 'u', provider: 'GOOGLE', capability: 'CALENDAR' }, 1000, 0);
    expect(signer.verify(token, 5000)).toBeNull();
  });

  it('rejects a forged or altered state', () => {
    const token = signer.sign({ uid: 'u', provider: 'GOOGLE', capability: 'CALENDAR' });
    const [payload, signature] = token.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        uid: 'someone-else',
        provider: 'GOOGLE',
        capability: 'CALENDAR',
        nonce: 'x',
        exp: Date.now() + 1e6,
      }),
    ).toString('base64url');
    expect(signer.verify(`${forgedPayload}.${signature}`)).toBeNull();
    expect(signer.verify(`${payload}.AAAA`)).toBeNull();
    expect(signer.verify('garbage')).toBeNull();
    // Another deployment's key cannot mint states for this one.
    expect(new OAuthStateSigner(key()).verify(token)).toBeNull();
  });
});
