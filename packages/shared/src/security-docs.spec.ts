import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Docs/SECURITY.md names, for every threat and control, the test that proves it. This opens each
 * file it names and looks for the words of the title, so the page cannot keep saying a thing is
 * tested after the test is renamed or removed (Step 6.1 exit condition: each threat has a named
 * control and a test or a documented check).
 */
const root = resolve(__dirname, '../../..');
const doc = readFileSync(resolve(root, 'Docs/SECURITY.md'), 'utf8');

const rows = doc
  .split('\n')
  .filter((line) => /^\| (T\d+|C\d+|[A-Z])/.test(line) && line.includes('`'))
  .filter((line) => !line.startsWith('| ---'));

const EVIDENCE = /`([\w./-]+\.spec\.ts)` — `([^`]+)`/g;

describe('Docs/SECURITY.md', () => {
  it('lists every threat in SRS 8.1 and every control in SRS 8.2', () => {
    const ids = rows.map((r) => r.split('|')[1]?.trim());
    for (let i = 1; i <= 8; i += 1) expect(ids).toContain(`T${i}`);
    for (let i = 1; i <= 10; i += 1) expect(ids).toContain(`C${i}`);
  });

  it('gives every threat and control a test or a stated check', () => {
    for (const row of rows.filter((r) => /^\| [TC]\d+ /.test(r))) {
      const id = row.split('|')[1]?.trim();
      const cited = [...row.matchAll(EVIDENCE)].length;
      expect(cited > 0 || row.includes('**Check:**'), `${id} has no evidence`).toBe(true);
    }
  });

  it('cites only tests that exist, by file and by the words of the title', () => {
    const missing: string[] = [];
    let checked = 0;
    for (const row of rows) {
      for (const match of row.matchAll(EVIDENCE)) {
        const [, file, title] = match as unknown as [string, string, string];
        checked += 1;
        const path = resolve(root, file);
        if (!existsSync(path)) {
          missing.push(`${file} does not exist`);
          continue;
        }
        if (!readFileSync(path, 'utf8').includes(title)) missing.push(`${file}: "${title}"`);
      }
    }
    expect(checked).toBeGreaterThan(40);
    expect(missing).toEqual([]);
  });
});
