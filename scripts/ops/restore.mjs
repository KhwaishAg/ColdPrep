#!/usr/bin/env node
/**
 * Restores a backup made by backup.mjs, and checks it.
 *
 *   node scripts/ops/restore.mjs backups/2026-10-10T...        # into a scratch database, verified
 *   node scripts/ops/restore.mjs <dir> --into coldprep_restore --keep   # leave it for inspection
 *   node scripts/ops/restore.mjs <dir> --live                  # into the real database (asks nothing: be sure)
 *
 * By default it restores into a NEW database, `coldprep_restore`, so a restore drill never touches
 * live data. It then compares the row count of every table with the manifest and the dump's
 * SHA-256, and drops the scratch database unless --keep is given. `--live` restores over the
 * database in DATABASE_URL (drops and recreates its objects): use it to recover, with the API and
 * the worker stopped.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  connectionArgs,
  loadEnv,
  parseArgs,
  parseDatabaseUrl,
  postgresTool,
  runTool,
  say,
  sha256,
} from './lib.mjs';

const args = parseArgs();
const dir = resolve(process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '');
const env = loadEnv();
const live = Boolean(args.live);
const db = parseDatabaseUrl(env.DATABASE_URL);
const target = live ? db.database : String(args.into ?? 'coldprep_restore');

function sql(psql, database, statement) {
  const r = spawnSync(
    psql.command,
    [
      ...psql.prefix,
      ...connectionArgs(db, psql),
      '-d',
      database,
      '-At',
      '-F',
      '|',
      '-c',
      statement,
    ],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD: db.password } },
  );
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr.trim().slice(0, 300)}`);
  return r.stdout.trim().split('\n').filter(Boolean);
}

async function main() {
  if (!existsSync(join(dir, 'manifest.json'))) {
    throw new Error('Give the backup folder, the one that holds manifest.json and db.dump.');
  }
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const dump = join(dir, 'db.dump');

  say('Checking the dump has not changed since it was made...');
  const hash = await sha256(dump);
  if (hash !== manifest.dumpSha256)
    throw new Error('db.dump does not match its checksum. Do not restore it.');

  const psql = postgresTool('psql');
  const restore = postgresTool('pg_restore');

  if (!live) {
    say(`Creating scratch database ${target}...`);
    sql(psql, 'postgres', `DROP DATABASE IF EXISTS "${target}" WITH (FORCE)`);
    sql(psql, 'postgres', `CREATE DATABASE "${target}"`);
  } else {
    say(`Restoring over ${target} (live). The API and worker should be stopped.`);
  }

  say('Restoring...');
  const started = Date.now();
  await runTool(
    restore,
    [
      ...connectionArgs(db, restore),
      '-d',
      target,
      '--no-owner',
      '--no-privileges',
      ...(live ? ['--clean', '--if-exists'] : []),
      '--exit-on-error',
    ],
    { env: { PGPASSWORD: db.password }, stdin: dump },
  );
  say(`  done in ${((Date.now() - started) / 1000).toFixed(1)} s`);

  say('Comparing every table with the manifest...');
  const tables = Object.keys(manifest.tables);
  const problems = [];
  for (const t of tables) {
    const got = Number(sql(psql, target, `select count(*) from "${t}"`)[0]);
    if (got !== manifest.tables[t])
      problems.push(`${t}: backup had ${manifest.tables[t]}, restored ${got}`);
  }
  const migrations = Number(sql(psql, target, 'select count(*) from "_prisma_migrations"')[0]);

  say(
    `  ${tables.length} tables, ${manifest.rows.toLocaleString('en-US')} rows, ${migrations} migrations applied`,
  );
  if (problems.length) {
    throw new Error(`The restore does not match the backup:\n  ${problems.join('\n  ')}`);
  }
  say('Restore verified: every table has the rows the backup recorded.');
  if (manifest.files) {
    say(
      `The backup also holds ${manifest.files} file(s) in ${join(dir, 'files')}; copy them back to the bucket (docs/DEPLOYMENT.md).`,
    );
  }

  if (!live && !args.keep) {
    sql(psql, 'postgres', `DROP DATABASE "${target}" WITH (FORCE)`);
    say(`Dropped ${target}.`);
  } else if (!live) {
    say(`Left ${target} in place; drop it with: DROP DATABASE "${target}";`);
  }
}

main().catch((error) => {
  process.stderr.write(`Restore failed: ${error.message}\n`);
  process.exitCode = 1;
});
