import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Docs/ACCEPTANCE.md maps every acceptance criterion in SRS 12 to the test that proves it. This
 * opens each file it names and looks for the words of the title, so the page cannot keep saying a
 * criterion is met after its test is renamed or removed (Step 6.2 exit condition).
 */
const root = resolve(__dirname, '../../..');
const doc = readFileSync(resolve(root, 'Docs/ACCEPTANCE.md'), 'utf8');
const rows = doc.split('\n').filter((line) => /^\| A-\d\.\d /.test(line));
const EVIDENCE = /`([\w./-]+\.spec\.ts)` — `([^`]+)`/g;

describe('Docs/ACCEPTANCE.md', () => {
  it('has a row for each of the 27 criteria in SRS 12', () => {
    const ids = rows.map((r) => r.split('|')[1]?.trim());
    expect(ids).toEqual([
      ...['A-1.1', 'A-1.2', 'A-1.3'],
      ...['A-2.1', 'A-2.2', 'A-2.3', 'A-2.4'],
      ...['A-3.1', 'A-3.2', 'A-3.3', 'A-3.4', 'A-3.5', 'A-3.6'],
      ...['A-4.1', 'A-4.2', 'A-4.3', 'A-4.4'],
      ...['A-5.1', 'A-5.2', 'A-5.3', 'A-5.4'],
      ...['A-6.1', 'A-6.2', 'A-6.3'],
    ]);
    const srs = readFileSync(resolve(root, 'Docs/SRS.md'), 'utf8');
    const section = srs.slice(srs.indexOf('## 12.1'), srs.indexOf('# 13. MVP Delivery Plan'));
    const criteria = section.split('\n').filter((l) => l.startsWith('- '));
    expect(criteria).toHaveLength(ids.length);
  });

  it('gives every criterion at least one test', () => {
    for (const row of rows) {
      const id = row.split('|')[1]?.trim();
      expect([...row.matchAll(EVIDENCE)].length, `${id} has no evidence`).toBeGreaterThan(0);
    }
  });

  it('cites only tests that exist, by file and by the words of the title', () => {
    const missing: string[] = [];
    for (const row of rows) {
      for (const match of row.matchAll(EVIDENCE)) {
        const [, file, title] = match as unknown as [string, string, string];
        const path = resolve(root, file);
        if (!existsSync(path)) missing.push(`${file} does not exist`);
        else if (!readFileSync(path, 'utf8').includes(title)) missing.push(`${file}: "${title}"`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('says plainly which criterion depends on a setting the owner has to make', () => {
    expect(doc).toMatch(/SYSTEM_MAIL_URL/);
    expect(doc).toMatch(/A-1\.1, recover access/);
  });
});
