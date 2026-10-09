import { Injectable } from '@nestjs/common';
import { scannerFromEnv, type MalwareScanner } from '@coldprep/integrations';
import { env } from '../config/config.module';
import { ValidationError } from './errors';

/** What the screen and the stored row say about a scan, never more than is known. */
export type ScanStatus = 'clean' | 'not-scanned';

/**
 * Checks an upload with the malware scanner, where there is one (SRS 7, SRS 8.1).
 *
 * `UPLOAD_SCAN` decides what a missing scanner means. `optional` (the default) accepts the file
 * and records it as not scanned, because a scanner is something a student's own machine may not
 * run; `required` refuses the file, for a deployment that has one; `off` skips it. A file the
 * scanner calls infected is refused in every mode but `off`, and the refusal never names the
 * signature to the student, only that the file was not accepted.
 */
@Injectable()
export class ScanService {
  private scanner: MalwareScanner | null = null;
  private modeOverride: 'off' | 'optional' | 'required' | null = null;

  private get active(): MalwareScanner {
    return (this.scanner ??= scannerFromEnv(env()));
  }

  /** For tests. */
  use(scanner: MalwareScanner | null): void {
    this.scanner = scanner;
  }

  /** For tests: the mode, without changing the environment. */
  useMode(mode: 'off' | 'optional' | 'required' | null): void {
    this.modeOverride = mode;
  }

  async check(buffer: Buffer): Promise<ScanStatus> {
    const mode = this.modeOverride ?? env().UPLOAD_SCAN;
    if (mode === 'off') return 'not-scanned';
    const verdict = await this.active.scan(buffer);
    if (verdict.status === 'infected') {
      throw new ValidationError(
        'That file was not accepted: the virus scanner flagged it. Check it on your computer, and upload a clean copy.',
      );
    }
    if (verdict.status === 'unavailable') {
      if (mode === 'required') {
        throw new ValidationError(
          'That file could not be checked for viruses right now, so it was not accepted. Try again in a moment.',
        );
      }
      return 'not-scanned';
    }
    return 'clean';
  }
}
