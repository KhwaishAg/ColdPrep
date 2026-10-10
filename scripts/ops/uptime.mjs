#!/usr/bin/env node
/**
 * Uptime monitor for NFR-003 (99.5% monthly availability). It reads the API's own `/health`, which
 * checks the database and the queue, and keeps a record:
 *
 *   node scripts/ops/uptime.mjs --url https://api.example.com/health --every 30
 *       watches until stopped, appends one JSON line per check to uptime.jsonl, and prints each
 *       change of state (UP, DEGRADED, DOWN) and a running availability figure.
 *
 *   node scripts/ops/uptime.mjs --url ... --once
 *       one check, exit code 0 when healthy and 1 when not: for cron, Task Scheduler, or a CI step.
 *
 *   node scripts/ops/uptime.mjs --report uptime.jsonl [--days 30]
 *       availability over the window, the outages, and whether 99.5% was met.
 *
 * "Available" is `status: ok` or `degraded` (the queue is down but reads work, as the API says
 * in health.controller.ts); `down` (no database) and no answer in 10 s are not.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs, say } from './lib.mjs';

const args = parseArgs();
const TARGET = 99.5;

async function check(url) {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const body = await res.json().catch(() => ({}));
    const status = res.ok ? (body.status ?? 'ok') : 'down';
    return { at: new Date().toISOString(), status, ms: Date.now() - started, code: res.status };
  } catch (error) {
    return {
      at: new Date().toISOString(),
      status: 'down',
      ms: Date.now() - started,
      code: 0,
      error: error.name === 'TimeoutError' ? 'no answer in 10 s' : 'unreachable',
    };
  }
}

const available = (s) => s.status === 'ok' || s.status === 'degraded';

export function summarise(samples, intervalMs) {
  const up = samples.filter(available).length;
  const outages = [];
  let open = null;
  for (const s of samples) {
    if (!available(s) && !open) open = { from: s.at, to: s.at, checks: 1 };
    else if (!available(s) && open) {
      open.to = s.at;
      open.checks += 1;
    } else if (available(s) && open) {
      outages.push(open);
      open = null;
    }
  }
  if (open) outages.push(open);
  return {
    checks: samples.length,
    availability: samples.length ? (up / samples.length) * 100 : 100,
    outages: outages.map((o) => ({
      ...o,
      seconds: Math.max(o.checks * (intervalMs / 1000), 0),
    })),
  };
}

function report(file, days) {
  if (!existsSync(file)) throw new Error(`No such file: ${file}`);
  const since = Date.now() - days * 86_400_000;
  const samples = readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))
    .filter((s) => Date.parse(s.at) >= since);
  if (samples.length < 2) {
    say('Not enough checks in that window to say anything.');
    return 1;
  }
  const gaps = samples.slice(1).map((s, i) => Date.parse(s.at) - Date.parse(samples[i].at));
  const interval = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] || 30_000;
  const r = summarise(samples, interval);
  say(
    `Window: last ${days} day(s), ${r.checks} checks about ${Math.round(interval / 1000)} s apart`,
  );
  say(`Availability: ${r.availability.toFixed(3)}% (target ${TARGET}%)`);
  say(`Outages: ${r.outages.length}`);
  for (const o of r.outages) say(`  ${o.from} for about ${Math.round(o.seconds)} s`);
  say(r.availability >= TARGET ? 'NFR-003 target met.' : 'NFR-003 target NOT met.');
  return r.availability >= TARGET ? 0 : 1;
}

async function main() {
  if (args.report) {
    process.exitCode = report(String(args.report), Number(args.days ?? 30));
    return;
  }
  const url = String(args.url ?? 'http://localhost:4000/health');
  if (args.once) {
    const s = await check(url);
    say(`${s.at} ${s.status.toUpperCase()} ${s.ms} ms${s.error ? ` (${s.error})` : ''}`);
    process.exitCode = available(s) ? 0 : 1;
    return;
  }
  const file = String(args.log ?? 'uptime.jsonl');
  const every = Number(args.every ?? 30) * 1000;
  const until = args.duration ? Date.now() + Number(args.duration) * 1000 : Infinity;
  let last = '';
  const seen = [];
  say(`Watching ${url} every ${every / 1000} s; writing ${file}. Ctrl-C to stop.`);
  while (Date.now() < until) {
    const s = await check(url);
    appendFileSync(file, `${JSON.stringify(s)}\n`);
    seen.push(s);
    if (s.status !== last) {
      say(`${s.at} ${s.status.toUpperCase()}${s.error ? ` (${s.error})` : ''}`);
      last = s.status;
    }
    await new Promise((r) => setTimeout(r, every));
  }
  const r = summarise(seen, every);
  say(
    `Availability over this run: ${r.availability.toFixed(3)}% in ${r.checks} checks, ${r.outages.length} outage(s).`,
  );
}

if (
  import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('uptime.mjs')
) {
  main();
}
