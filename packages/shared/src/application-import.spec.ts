import { describe, expect, it } from 'vitest';
import {
  IMPORT_TEMPLATE,
  MAX_IMPORT_ROWS,
  parseCsv,
  readApplicationSheet,
  stageFromWords,
} from './application-import';

describe('reading a student’s own sheet of applications', () => {
  it('matches columns by meaning, in any order, and reports what it did not use', () => {
    const sheet = readApplicationSheet(
      'Organisation,Position,Status,Salary hint,City\nAcme,Backend Intern,Applied,5 LPA,Pune\n',
    );
    expect(sheet.problems).toEqual([]);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]).toMatchObject({
      line: 2,
      company: 'Acme',
      role: 'Backend Intern',
      stage: 'APPLIED',
      location: 'Pune',
    });
    expect(sheet.ignoredColumns).toEqual(['Salary hint']);
  });

  it('reads quoted fields, commas and line breaks inside them, and a byte-order mark', () => {
    const csv = '﻿Company,Role,Notes\n"Acme, Inc.","SDE ""Intern""","line one\nline two"\n';
    const { rows } = readApplicationSheet(csv);
    expect(rows[0]?.company).toBe('Acme, Inc.');
    expect(rows[0]?.role).toBe('SDE "Intern"');
    expect(rows[0]?.notes).toBe('line one line two');
  });

  it('detects semicolons and tabs, as Excel exports them in some locales', () => {
    expect(readApplicationSheet('Company;Role\nAcme;Intern').delimiter).toBe(';');
    expect(readApplicationSheet('Company\tRole\nAcme\tIntern').delimiter).toBe('\t');
    expect(parseCsv('a;b\n1;2', ';')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('reads the stage words people actually use, and says when it could not', () => {
    const words: [string, string][] = [
      ['Applied', 'APPLIED'],
      ['Online assessment cleared', 'OA_PPT'],
      ['Technical interview scheduled', 'TECHNICAL_INTERVIEW'],
      ['HR round', 'HR_INTERVIEW'],
      ['Got an offer', 'OFFER'],
      ['Offer accepted', 'ACCEPTED'],
      ['Rejected', 'REJECTED'],
      ['No response', 'REJECTED'],
      ['To apply', 'SAVED'],
      ['Emailed the recruiter', 'CONTACTED'],
    ];
    for (const [text, stage] of words) expect(stageFromWords(text), text).toBe(stage);
    expect(stageFromWords('')).toBeNull();
    const { rows } = readApplicationSheet('Company,Role,Status\nAcme,Intern,Vibes\n');
    expect(rows[0]?.stage).toBe('SAVED');
    expect(rows[0]?.notices.join(' ')).toMatch(/not recognised/);
  });

  it('without a stage column, imports as Applied and says so once per row', () => {
    const { rows } = readApplicationSheet('Company,Role\nAcme,Intern\n');
    expect(rows[0]?.stage).toBe('APPLIED');
    expect(rows[0]?.notices[0]).toMatch(/no stage column/);
  });

  it('reports a row it cannot read with its line number, and keeps the others', () => {
    const { rows } = readApplicationSheet('Company,Role\nAcme,Intern\n,Analyst\nBeta,\n');
    expect(rows.map((r) => [r.line, r.problems.length])).toEqual([
      [2, 0],
      [3, 1],
      [4, 1],
    ]);
    expect(rows[1]?.problems[0]).toBe('No company on this row.');
  });

  it('refuses a file with no company or role column, naming what to call it', () => {
    const sheet = readApplicationSheet('Name,Thing\nAcme,Intern\n');
    expect(sheet.rows).toEqual([]);
    expect(sheet.problems.join(' ')).toMatch(/"Company"/);
    expect(sheet.problems.join(' ')).toMatch(/"Role"/);
  });

  it('marks the second of two identical rows rather than importing it twice', () => {
    const { rows } = readApplicationSheet('Company,Role\nAcme,Intern\nacme,intern\n');
    expect(rows[0]?.problems).toEqual([]);
    expect(rows[1]?.problems[0]).toMatch(/Repeats/);
  });

  it('keeps a link only if it is a web address', () => {
    const { rows } = readApplicationSheet(
      'Company,Role,Link\nA,X,acme.example/jobs\nB,Y,not a link\nC,Z,javascript:alert(1)\n',
    );
    expect(rows[0]?.link).toBe('https://acme.example/jobs');
    expect(rows[1]?.link).toBeUndefined();
    expect(rows[2]?.link).toBeUndefined();
  });

  it('stops at the limit and says how many it left', () => {
    const lines = [
      'Company,Role',
      ...Array.from({ length: MAX_IMPORT_ROWS + 5 }, (_, i) => `C${i},R`),
    ];
    const sheet = readApplicationSheet(lines.join('\n'));
    expect(sheet.rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(sheet.problems[0]).toMatch(new RegExp(`${MAX_IMPORT_ROWS + 5} rows`));
  });

  it('reads its own template without a single problem', () => {
    const sheet = readApplicationSheet(IMPORT_TEMPLATE);
    expect(sheet.problems).toEqual([]);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]).toMatchObject({
      company: 'Acme Labs',
      stage: 'APPLIED',
      type: 'INTERNSHIP',
      channel: 'OFF_CAMPUS',
      appliedOn: '2026-09-12',
    });
    expect(sheet.rows[0]?.problems).toEqual([]);
  });
});
