import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { TokenCipher, cipherFromEnv } from './crypto';
import { rotateTokenEncryption } from './rotation';
import { PURPOSE } from './tokens';
import { ClamdScanner, NoScanner, scannerFromEnv } from './scan';
import { eraseAccount } from './erase';

const key = (fill: number) => Buffer.alloc(32, fill).toString('base64');

describe('rotating the encryption key (SRS 8.2, NFR-006)', () => {
  it('reads values made with the previous key and writes new ones with the current', () => {
    const old = cipherFromEnv({ ENCRYPTION_KEY: key(1), ENCRYPTION_KEY_VERSION: 1 });
    const stored = old.encrypt('refresh-token', PURPOSE.refresh);
    expect(stored.keyVersion).toBe(1);

    const now = cipherFromEnv({
      ENCRYPTION_KEY: key(2),
      ENCRYPTION_KEY_VERSION: 2,
      ENCRYPTION_KEYS_PREVIOUS: JSON.stringify({ '1': key(1) }),
    });
    expect(now.decrypt(stored.value, 1, PURPOSE.refresh)).toBe('refresh-token');
    expect(now.encrypt('x', PURPOSE.access).keyVersion).toBe(2);
  });

  it('cannot read a value once its key has been dropped, and says so without naming a key', () => {
    const old = cipherFromEnv({ ENCRYPTION_KEY: key(1) });
    const stored = old.encrypt('t', PURPOSE.access);
    const dropped = cipherFromEnv({ ENCRYPTION_KEY: key(2), ENCRYPTION_KEY_VERSION: 2 });
    expect(() => dropped.decrypt(stored.value, 1, PURPOSE.access)).toThrow(/no longer available/);
  });

  it('refuses a bad version or a previous-keys value that is not JSON', () => {
    expect(() => cipherFromEnv({ ENCRYPTION_KEY: key(1), ENCRYPTION_KEY_VERSION: 0 })).toThrow(
      /whole number/,
    );
    expect(() =>
      cipherFromEnv({ ENCRYPTION_KEY: key(1), ENCRYPTION_KEYS_PREVIOUS: 'nope' }),
    ).toThrow(/JSON object/);
  });

  function fakeAccounts(
    rows: {
      id: string;
      accessToken: string | null;
      refreshToken: string | null;
      keyVersion: number;
    }[],
  ) {
    return {
      connectedAccount: {
        findMany: ({
          take,
          cursor,
          skip,
        }: {
          take: number;
          cursor?: { id: string };
          skip?: number;
        }) => {
          const start = cursor ? rows.findIndex((r) => r.id === cursor.id) + (skip ?? 0) : 0;
          return Promise.resolve(rows.slice(start, start + take).map((r) => ({ ...r })));
        },
        update: ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<(typeof rows)[number]>;
        }) => {
          Object.assign(
            rows.find((r) => r.id === where.id)!,
            data,
          );
          return Promise.resolve();
        },
      },
    };
  }

  it('re-encrypts every account on an old key, and only those', async () => {
    const v1 = new TokenCipher({ 1: Buffer.alloc(32, 1) }, 1);
    const v2 = cipherFromEnv({
      ENCRYPTION_KEY: key(2),
      ENCRYPTION_KEY_VERSION: 2,
      ENCRYPTION_KEYS_PREVIOUS: JSON.stringify({ '1': key(1) }),
    });
    const rows = [
      {
        id: 'a',
        accessToken: v1.encrypt('access-a', PURPOSE.access).value,
        refreshToken: v1.encrypt('refresh-a', PURPOSE.refresh).value,
        keyVersion: 1,
      },
      {
        id: 'b',
        accessToken: v2.encrypt('access-b', PURPOSE.access).value,
        refreshToken: null,
        keyVersion: 2,
      },
      {
        id: 'c',
        accessToken: null,
        refreshToken: v1.encrypt('refresh-c', PURPOSE.refresh).value,
        keyVersion: 1,
      },
    ];
    const result = await rotateTokenEncryption(fakeAccounts(rows) as never, v2, { batchSize: 2 });
    expect(result).toEqual({ rotated: 2, alreadyCurrent: 1, failed: 0 });
    expect(rows.map((r) => r.keyVersion)).toEqual([2, 2, 2]);
    expect(v2.decrypt(rows[0]!.accessToken!, 2, PURPOSE.access)).toBe('access-a');
    expect(v2.decrypt(rows[0]!.refreshToken!, 2, PURPOSE.refresh)).toBe('refresh-a');
    expect(v2.decrypt(rows[2]!.refreshToken!, 2, PURPOSE.refresh)).toBe('refresh-c');
    // A second run finds nothing to do.
    expect(await rotateTokenEncryption(fakeAccounts(rows) as never, v2)).toEqual({
      rotated: 0,
      alreadyCurrent: 3,
      failed: 0,
    });
  });

  it('leaves an account alone that no key held can read, and counts it', async () => {
    const stranger = new TokenCipher({ 7: Buffer.alloc(32, 7) }, 7);
    const v2 = cipherFromEnv({ ENCRYPTION_KEY: key(2), ENCRYPTION_KEY_VERSION: 2 });
    const rows = [
      {
        id: 'x',
        accessToken: stranger.encrypt('t', PURPOSE.access).value,
        refreshToken: null,
        keyVersion: 1,
      },
    ];
    const before = JSON.stringify(rows);
    expect(await rotateTokenEncryption(fakeAccounts(rows) as never, v2)).toEqual({
      rotated: 0,
      alreadyCurrent: 0,
      failed: 1,
    });
    expect(JSON.stringify(rows)).toBe(before);
  });
});

describe('malware scanning (SRS 7, SRS 8.1)', () => {
  let server: net.Server | null = null;
  afterEach(() => new Promise<void>((done) => (server ? server.close(() => done()) : done())));

  /** A stand-in for clamd that speaks its INSTREAM protocol and answers by what it was sent. */
  function fakeClamd(answer: (received: Buffer) => string): Promise<number> {
    return new Promise((resolve) => {
      server = net.createServer((socket) => {
        const chunks: Buffer[] = [];
        socket.on('data', (data) => {
          chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
          const all = Buffer.concat(chunks);
          // The command, then length-prefixed chunks, ended by a zero length.
          if (all.length >= 10 && all.subarray(all.length - 4).equals(Buffer.alloc(4))) {
            const body = all.subarray(10);
            const parts: Buffer[] = [];
            for (let i = 0; i + 4 <= body.length;) {
              const length = body.readUInt32BE(i);
              if (length === 0) break;
              parts.push(body.subarray(i + 4, i + 4 + length));
              i += 4 + length;
            }
            socket.write(`${answer(Buffer.concat(parts))}\0`);
          }
        });
      });
      server.listen(0, '127.0.0.1', () => resolve((server!.address() as net.AddressInfo).port));
    });
  }

  it('says clean for a file the scanner passes, and infected, with the signature, for one it flags', async () => {
    const port = await fakeClamd((file) =>
      file.includes('EICAR') ? 'stream: Eicar-Test-Signature FOUND' : 'stream: OK',
    );
    const scanner = new ClamdScanner('127.0.0.1', port);
    expect(await scanner.scan(Buffer.from('a harmless file'))).toEqual({ status: 'clean' });
    expect(await scanner.scan(Buffer.from('X5O!P%@AP EICAR-STANDARD'))).toEqual({
      status: 'infected',
      signature: 'Eicar-Test-Signature',
    });
  });

  it('sends a large file in chunks, whole', async () => {
    let seen = 0;
    const port = await fakeClamd((file) => {
      seen = file.length;
      return 'stream: OK';
    });
    const big = Buffer.alloc(300_000, 1);
    expect(await new ClamdScanner('127.0.0.1', port).scan(big)).toEqual({ status: 'clean' });
    expect(seen).toBe(300_000);
  });

  it('says it could not tell, rather than clean, when the scanner is down, silent or unreadable', async () => {
    const down = await new ClamdScanner('127.0.0.1', 1, 500).scan(Buffer.from('x'));
    expect(down.status).toBe('unavailable');
    const port = await fakeClamd(() => 'something nobody expected');
    expect((await new ClamdScanner('127.0.0.1', port).scan(Buffer.from('x'))).status).toBe(
      'unavailable',
    );
    expect((await new NoScanner().scan()).status).toBe('unavailable');
  });

  it('is chosen by the environment', () => {
    expect(scannerFromEnv({})).toBeInstanceOf(NoScanner);
    expect(scannerFromEnv({ CLAMAV_HOST: 'localhost', CLAMAV_PORT: '3310' })).toBeInstanceOf(
      ClamdScanner,
    );
  });
});

describe('erasing an account (NFR-008)', () => {
  const user = (present: boolean) => {
    const calls: string[] = [];
    return {
      calls,
      prisma: {
        user: {
          findUnique: () => Promise.resolve(present ? { id: 'u' } : null),
          delete: () => {
            calls.push('delete user');
            return Promise.resolve();
          },
        },
      },
    };
  };

  it('withdraws access first, removes files next and the account last', async () => {
    const { calls, prisma } = user(true);
    const result = await eraseAccount(prisma as never, 'user-id-12345', {
      revokeAll: () => {
        calls.push('revoke');
        return Promise.resolve({ revoked: 2, notRevoked: 0 });
      },
      deletePrefix: (prefix) => {
        calls.push(prefix);
        return Promise.resolve(1);
      },
    });
    expect(calls).toEqual([
      'revoke',
      'resumes/user-id-12345/',
      'attachments/user-id-12345/',
      'exports/user-id-12345/',
      'delete user',
    ]);
    expect(result).toEqual({ erased: true, files: 3, revoked: 2, notRevoked: 0 });
  });

  it('still removes the account when no file storage is set up', async () => {
    const { calls, prisma } = user(true);
    await eraseAccount(prisma as never, 'u', {
      revokeAll: () => Promise.resolve({ revoked: 0, notRevoked: 0 }),
      deletePrefix: null,
    });
    expect(calls).toEqual(['delete user']);
  });

  it('does nothing for an account that is already gone', async () => {
    const { calls, prisma } = user(false);
    const result = await eraseAccount(prisma as never, 'u', {
      revokeAll: () => Promise.reject(new Error('never called')),
      deletePrefix: null,
    });
    expect(result.erased).toBe(false);
    expect(calls).toEqual([]);
  });

  it('keeps the account when removing files fails, so it can be deleted again', async () => {
    const { calls, prisma } = user(true);
    await expect(
      eraseAccount(prisma as never, 'u', {
        revokeAll: () => Promise.resolve({ revoked: 0, notRevoked: 0 }),
        deletePrefix: () => Promise.reject(new Error('down')),
      }),
    ).rejects.toThrow('down');
    expect(calls).toEqual([]);
  });
});
