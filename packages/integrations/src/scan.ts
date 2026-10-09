import net from 'node:net';

/**
 * Malware scanning for uploads (SRS 7: "malware-scanned where feasible"; SRS 8.1).
 *
 * ClamAV is free and runs next to the API (`docker compose --profile scan up -d`). The API talks
 * to it over its own socket protocol (clamd INSTREAM) so nothing leaves the machine, and the
 * scanner is a port, so a different one can replace it without the domain noticing (NFR-014).
 */
export type ScanVerdict =
  | { status: 'clean' }
  | { status: 'infected'; signature: string }
  /** No scanner is set up, or it did not answer. Says nothing about the file. */
  | { status: 'unavailable'; reason: string };

export interface MalwareScanner {
  scan(buffer: Buffer): Promise<ScanVerdict>;
}

export class NoScanner implements MalwareScanner {
  scan(): Promise<ScanVerdict> {
    return Promise.resolve({ status: 'unavailable', reason: 'No scanner is set up.' });
  }
}

const CHUNK = 64 * 1024;

/** clamd over TCP, using `zINSTREAM`: length-prefixed chunks, ended by a zero length. */
export class ClamdScanner implements MalwareScanner {
  constructor(
    private readonly host: string,
    private readonly port = 3310,
    private readonly timeoutMs = 15_000,
  ) {}

  scan(buffer: Buffer): Promise<ScanVerdict> {
    return new Promise((resolve) => {
      const socket = net.createConnection({ host: this.host, port: this.port });
      let settled = false;
      const done = (verdict: ScanVerdict): void => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve(verdict);
      };
      socket.setTimeout(this.timeoutMs, () =>
        done({ status: 'unavailable', reason: 'The scanner did not answer in time.' }),
      );
      socket.on('error', () =>
        done({ status: 'unavailable', reason: 'The scanner could not be reached.' }),
      );

      let reply = '';
      socket.on('data', (data) => {
        reply += data.toString('utf8');
        if (!reply.includes('\0') && !reply.includes('\n')) return;
        const line = reply.replace(/\0/g, '').trim();
        const found = /^stream: (.+) FOUND$/.exec(line);
        if (found) return done({ status: 'infected', signature: found[1] as string });
        if (/^stream: OK$/.test(line)) return done({ status: 'clean' });
        return done({
          status: 'unavailable',
          reason: 'The scanner gave an answer ColdPrep cannot read.',
        });
      });

      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let i = 0; i < buffer.length; i += CHUNK) {
          const chunk = buffer.subarray(i, i + CHUNK);
          const length = Buffer.alloc(4);
          length.writeUInt32BE(chunk.length);
          socket.write(length);
          socket.write(chunk);
        }
        socket.write(Buffer.alloc(4));
      });
    });
  }
}

export function scannerFromEnv(env: {
  CLAMAV_HOST?: string;
  CLAMAV_PORT?: number | string;
}): MalwareScanner {
  return env.CLAMAV_HOST
    ? new ClamdScanner(env.CLAMAV_HOST, Number(env.CLAMAV_PORT ?? 3310))
    : new NoScanner();
}
