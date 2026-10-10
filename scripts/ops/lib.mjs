// Shared by backup.mjs, restore.mjs and uptime.mjs. Plain Node, no dependencies of its own.
import { spawn, spawnSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

export const say = (line = '') => process.stdout.write(`${line}\n`);

export function parseArgs(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    out[a.slice(2)] = next && !next.startsWith('--') ? next : true;
  }
  return out;
}

/** Reads `.env` if there is one; real environment variables win. */
export function loadEnv(file = resolve('.env')) {
  const fromFile = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line || line.startsWith('#') || !line.includes('=')) continue;
      const i = line.indexOf('=');
      fromFile[line.slice(0, i)] = line.slice(i + 1).replace(/^"|"$/g, '');
    }
  }
  return { ...fromFile, ...process.env };
}

/** postgresql://user:pw@host:5432/db?x=y -> parts, without ever printing the password. */
export function parseDatabaseUrl(url) {
  const u = new URL(url);
  return {
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    host: u.hostname,
    port: u.port || '5432',
    database: u.pathname.replace(/^\//, ''),
  };
}

/**
 * How to run a Postgres client tool. Uses the one on the PATH; falls back to the Postgres
 * container from docker compose, which is where development keeps it.
 */
export function postgresTool(tool, container = 'coldprep-postgres') {
  const local = spawnSync(tool, ['--version'], { encoding: 'utf8' });
  if (local.status === 0) return { command: tool, prefix: [], local: true };
  const docker = spawnSync('docker', ['exec', container, tool, '--version'], { encoding: 'utf8' });
  if (docker.status === 0) {
    return { command: 'docker', prefix: ['exec', '-i', container, tool], local: false };
  }
  throw new Error(
    `${tool} is not installed here, and the ${container} container is not running. ` +
      'Install the PostgreSQL client tools, or start docker compose.',
  );
}

export function connectionArgs(db, { local }) {
  // Inside the container the server is on localhost; outside it, wherever the URL says.
  return local ? ['-h', db.host, '-p', db.port, '-U', db.user] : ['-h', 'localhost', '-U', db.user];
}

export function runTool(tool, args, { env = {}, stdin, stdout } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(tool.command, [...tool.prefix, ...args], {
      env: { ...process.env, ...env },
      stdio: [stdin ? 'pipe' : 'ignore', stdout ? 'pipe' : 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    if (stdin) createReadStream(stdin).pipe(child.stdin);
    if (stdout) child.stdout.pipe(stdout);
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolvePromise();
      else
        reject(
          new Error(
            `${tool.command} ${args[0] ?? ''} exited ${code}: ${stderr.trim().slice(0, 400)}`,
          ),
        );
    });
  });
}

export function sha256(file) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    createReadStream(file)
      .on('data', (d) => hash.update(d))
      .on('end', () => resolvePromise(hash.digest('hex')))
      .on('error', reject);
  });
}

/** The S3 client the app already uses, borrowed from the integrations package. */
export function s3Client(env) {
  const req = createRequire(resolve('packages/integrations/package.json'));
  const { S3Client } = req('@aws-sdk/client-s3');
  return new S3Client({
    region: env.S3_REGION || 'us-east-1',
    endpoint: env.S3_ENDPOINT || undefined,
    forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false',
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
  });
}

export function s3Commands() {
  const req = createRequire(resolve('packages/integrations/package.json'));
  return req('@aws-sdk/client-s3');
}
