#!/usr/bin/env node
/**
 * Runs the load test against its own copy of the stack, so it never touches your data:
 *
 *   pnpm load                       # 10,000 accounts of ballast, 40 students, 10/50/100 at once
 *   pnpm load -- --ballast 2000     # a smaller database
 *   pnpm load -- --levels 25,100 --duration 30
 *
 * It makes a separate Postgres database (`coldprep_load`) in the Postgres from docker compose,
 * migrates it, starts an API on port 4100 and a worker against it, using Redis database 2, runs
 * `load-test.mjs`, and removes the database and stops both processes when done (even if it
 * fails). Docker has to be running, and `pnpm build` has to have been run.
 */
import { spawn, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const LOAD_DB = 'coldprep_load';
const PORT = 4100;
const passthrough = process.argv.slice(2).filter((a) => a !== '--');

const run = (command, args, options = {}) =>
  spawnSync(command, args, {
    encoding: 'utf8',
    shell: command === 'pnpm' && process.platform === 'win32',
    ...options,
  });
const say = (line) => process.stdout.write(`${line}\n`);

function psql(sql) {
  const r = run('docker', [
    'exec',
    'coldprep-postgres',
    'psql',
    '-U',
    'coldprep',
    '-d',
    'postgres',
    '-c',
    sql,
  ]);
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr}`);
}

async function waitFor(url, seconds) {
  const until = Date.now() + seconds * 1000;
  while (Date.now() < until) {
    if (
      await fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not come up in ${seconds} s`);
}

const children = [];
async function main() {
  const env = (await import('node:fs')).readFileSync(resolve('.env'), 'utf8');
  const base = Object.fromEntries(
    env
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#') && l.includes('='))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]),
  );
  const dbUrl = base.DATABASE_URL.replace(/\/[^/?]+(\?|$)/, `/${LOAD_DB}$1`);
  const redisUrl = `${base.REDIS_URL.replace(/\/\d+$/, '')}/2`;
  const stack = {
    ...process.env,
    ...base,
    DATABASE_URL: dbUrl,
    REDIS_URL: redisUrl,
    API_PORT: String(PORT),
    API_ORIGIN: `http://localhost:${PORT}`,
    BETTER_AUTH_URL: `http://localhost:${PORT}`,
    NODE_ENV: 'test',
    DISABLE_RATE_LIMIT: 'true',
    LOG_LEVEL: 'warn',
  };

  say(`Making database ${LOAD_DB}...`);
  psql(`DROP DATABASE IF EXISTS ${LOAD_DB} WITH (FORCE)`);
  psql(`CREATE DATABASE ${LOAD_DB}`);
  const migrate = run('pnpm', ['--filter', '@coldprep/db', 'exec', 'prisma', 'migrate', 'deploy'], {
    env: stack,
  });
  if (migrate.status !== 0)
    throw new Error(`migrate failed:\n${migrate.stdout}\n${migrate.stderr}`);

  say(`Starting the API on :${PORT} and a worker (Redis database 2)...`);
  for (const [name, entry] of [
    ['api', 'apps/api/dist/main.js'],
    ['worker', 'apps/worker/dist/main.js'],
  ]) {
    const child = spawn(process.execPath, [resolve(entry)], {
      env: stack,
      stdio: 'ignore',
    });
    child.on('exit', (code) => code && say(`  ${name} exited with ${code}`));
    children.push(child);
  }
  await waitFor(`http://localhost:${PORT}/health`, 60);

  const result = spawnSync(
    process.execPath,
    [
      resolve('scripts/load/load-test.mjs'),
      '--base',
      `http://localhost:${PORT}`,
      '--ballast',
      '10000',
      ...passthrough,
    ],
    { env: stack, stdio: 'inherit' },
  );
  process.exitCode = result.status ?? 1;
}

async function stop() {
  for (const child of children) child.kill();
  await new Promise((r) => setTimeout(r, 1500));
  try {
    psql(`DROP DATABASE IF EXISTS ${LOAD_DB} WITH (FORCE)`);
    say(`Removed database ${LOAD_DB}.`);
  } catch (error) {
    say(`Could not remove ${LOAD_DB}: ${error.message}`);
  }
}

main()
  .catch((error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exitCode = 1;
  })
  .finally(stop);
