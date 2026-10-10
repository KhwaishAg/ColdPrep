#!/usr/bin/env node
/**
 * Backs up ColdPrep: the database and the files in object storage.
 *
 *   node scripts/ops/backup.mjs                    # to ./backups/<timestamp>/
 *   node scripts/ops/backup.mjs --out /mnt/backup --keep 14
 *   node scripts/ops/backup.mjs --no-files         # the database only
 *
 * It writes db.dump (a custom-format pg_dump: compressed, restorable table by table),
 * files/<key> for each object in the bucket, and manifest.json with a SHA-256 of the dump, the row
 * count of every table and the object count, which restore.mjs checks against. Nothing it prints
 * contains the password or a token (NFR-013). Files in a backup are the student's data, so the
 * backup is as sensitive as the database: keep it somewhere only you can read (docs/DEPLOYMENT.md).
 */
import { createWriteStream, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  connectionArgs,
  loadEnv,
  parseArgs,
  parseDatabaseUrl,
  postgresTool,
  runTool,
  s3Client,
  s3Commands,
  say,
  sha256,
} from './lib.mjs';

const args = parseArgs();
const env = loadEnv();
const db = parseDatabaseUrl(env.DATABASE_URL);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = resolve(String(args.out ?? 'backups'));
const dir = join(root, stamp);
mkdirSync(dir, { recursive: true });

async function tableCounts(psql) {
  // Exact counts, table by table, from the catalogue's own list.
  const { spawnSync } = await import('node:child_process');
  const run = (sql) => {
    const r = spawnSync(
      psql.command,
      [...psql.prefix, ...connectionArgs(db, psql), '-d', db.database, '-At', '-F', '|', '-c', sql],
      { encoding: 'utf8', env: { ...process.env, PGPASSWORD: db.password } },
    );
    if (r.status !== 0) throw new Error(`psql failed: ${r.stderr.trim().slice(0, 300)}`);
    return r.stdout.trim().split('\n').filter(Boolean);
  };
  const tables = run(
    "select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1",
  );
  const counts = {};
  for (const t of tables) counts[t] = Number(run(`select count(*) from "${t}"`)[0]);
  return counts;
}

async function main() {
  const dump = postgresTool('pg_dump');
  const psql = postgresTool('psql');
  const file = join(dir, 'db.dump');

  say(`Dumping ${db.database}...`);
  const out = createWriteStream(file);
  await runTool(
    dump,
    [...connectionArgs(db, dump), '-d', db.database, '-Fc', '--no-owner', '--no-privileges'],
    { env: { PGPASSWORD: db.password }, stdout: out },
  );
  await new Promise((r) => out.end(r));

  const counts = await tableCounts(psql);
  const manifest = {
    createdAt: new Date().toISOString(),
    database: db.database,
    dumpSha256: await sha256(file),
    tables: counts,
    rows: Object.values(counts).reduce((a, b) => a + b, 0),
    files: 0,
    filesBucket: null,
  };

  if (!args['no-files'] && env.S3_BUCKET && env.S3_ENDPOINT !== undefined) {
    say(`Copying files from bucket ${env.S3_BUCKET}...`);
    try {
      const client = s3Client(env);
      const { ListObjectsV2Command, GetObjectCommand } = s3Commands();
      let token;
      do {
        const page = await client.send(
          new ListObjectsV2Command({ Bucket: env.S3_BUCKET, ContinuationToken: token }),
        );
        for (const object of page.Contents ?? []) {
          const body = await client.send(
            new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: object.Key }),
          );
          const target = join(dir, 'files', ...object.Key.split('/'));
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, Buffer.from(await body.Body.transformToByteArray()));
          manifest.files += 1;
        }
        token = page.IsTruncated ? page.NextContinuationToken : undefined;
      } while (token);
      manifest.filesBucket = env.S3_BUCKET;
    } catch (error) {
      throw new Error(`Could not read the file bucket: ${error.message}`);
    }
  }

  writeFileSync(join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  say(`Backup written to ${dir}`);
  say(
    `  ${Object.keys(counts).length} tables, ${manifest.rows.toLocaleString('en-US')} rows, ${manifest.files} files`,
  );

  if (args.keep) {
    const keep = Number(args.keep);
    const old = readdirSync(root)
      .filter((n) => /^\d{4}-\d{2}-\d{2}T/.test(n))
      .sort()
      .slice(0, -keep);
    for (const name of old) rmSync(join(root, name), { recursive: true, force: true });
    if (old.length) say(`  removed ${old.length} older backup(s), keeping ${keep}`);
  }
}

main().catch((error) => {
  process.stderr.write(`Backup failed: ${error.message}\n`);
  process.exitCode = 1;
});
