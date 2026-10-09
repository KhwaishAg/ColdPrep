#!/usr/bin/env node
/**
 * Load test for ColdPrep (SRS 14, NFR-001, NFR-010).
 *
 *   node scripts/load/load-test.mjs --ballast 10000 --users 50 --levels 10,50,100 --duration 15
 *
 * What it does, in order:
 *   1. Fills the database with ballast: thousands of other students' data, so the figures are
 *      measured at the table sizes of 10,000 accounts and not on an empty database (NFR-010).
 *   2. Signs a few dozen students up through the API and gives each a realistic amount of data.
 *   3. For each concurrency level, runs that many simulated students for a fixed time, each
 *      reading the dashboard, applications, tasks, Today, analytics, preparation and memory in
 *      a realistic mix, and records every response time (NFR-001: p95 within 500 ms).
 *   4. Queues background jobs from every student at once, and times how long the queue takes
 *      to empty if a worker is running (NFR-002).
 *   5. Prints a table and writes the raw figures to scripts/load/results/.
 *
 * Run the API with `NODE_ENV=test DISABLE_RATE_LIMIT=true`, so the limits that stop one client
 * flooding the API do not measure themselves. `--cleanup` removes everything it made. It only
 * ever touches accounts whose email ends in `@load.invalid`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .flatMap((a, i, all) =>
      a.startsWith('--')
        ? [[a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]]
        : [],
    ),
);
const BASE = String(args.base ?? 'http://localhost:4000');
const USERS = Number(args.users ?? 40);
const BALLAST = Number(args.ballast ?? 0);
const DURATION = Number(args.duration ?? 15);
// Milliseconds a virtual student pauses between requests. 0 is a stress test; a real person is seconds.
let THINK = Number(args.think ?? 0);
const ASKED_THINK = THINK;
const LEVELS = String(args.levels ?? '10,50,100')
  .split(',')
  .map(Number);
const DOMAIN = '@load.invalid';
const PASSWORD = 'load-test-passphrase-2026';

const require = createRequire(resolve('apps/api/package.json'));
require('dotenv').config({ path: resolve('.env') });
const { PrismaClient, createPgAdapter } = require('@coldprep/db');
const prisma = new PrismaClient({ adapter: createPgAdapter(process.env.DATABASE_URL, 5) });

const log = (line = '') => process.stdout.write(`${line}\n`);
const id = () => randomUUID().replace(/-/g, '').slice(0, 25);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const day = 86_400_000;

// ---- data ----------------------------------------------------------------------------------------------

const STAGES = [
  'SAVED',
  'APPLIED',
  'ACKNOWLEDGED',
  'OA_PPT',
  'TECHNICAL_INTERVIEW',
  'HR_INTERVIEW',
  'OFFER',
  'REJECTED',
];
const TYPES = ['INTERNSHIP', 'FULL_TIME', 'INTERNSHIP_PLUS_PPO'];
const CATEGORIES = ['APPLICATION', 'OUTREACH', 'PREPARATION', 'FOLLOW_UP', 'ADMIN', 'OTHER'];

/** One student's rows, as plain objects with ids made here so they can be inserted in bulk. */
function studentRows(userId, size) {
  const now = Date.now();
  const rows = {
    companies: [],
    opportunities: [],
    applications: [],
    events: [],
    tasks: [],
    calendar: [],
  };
  for (let c = 0; c < size.companies; c += 1) {
    const companyId = id();
    rows.companies.push({
      id: companyId,
      userId,
      name: `Company ${c} ${userId.slice(0, 6)}`,
      domain: `c${c}-${userId.slice(0, 8)}.example`,
    });
    for (let o = 0; o < size.rolesPerCompany; o += 1) {
      const opportunityId = id();
      rows.opportunities.push({
        id: opportunityId,
        userId,
        companyId,
        title: `Role ${o}`,
        type: pick(TYPES),
      });
      const applicationId = id();
      const stage = pick(STAGES);
      rows.applications.push({
        id: applicationId,
        userId,
        opportunityId,
        channel: Math.random() < 0.4 ? 'ON_CAMPUS' : 'OFF_CAMPUS',
        stage,
        lastActivityAt: new Date(now - Math.random() * 30 * day),
      });
      const steps = Math.min(STAGES.indexOf(stage) + 1, 4);
      for (let e = 0; e < steps; e += 1) {
        rows.events.push({
          id: id(),
          userId,
          applicationId,
          type: e === 0 ? 'CREATED' : 'STAGE_CHANGED',
          toStage: STAGES[Math.min(e, STAGES.length - 1)],
          summary: e === 0 ? 'Added to your pipeline' : 'Moved on',
          occurredAt: new Date(now - (steps - e) * 3 * day),
        });
      }
    }
  }
  for (let t = 0; t < size.tasks; t += 1) {
    rows.tasks.push({
      id: id(),
      userId,
      title: `Task ${t}`,
      category: pick(CATEGORIES),
      dueAt: new Date(now + ((t % 9) - 3) * day),
      estimateMinutes: 30,
    });
  }
  for (let v = 0; v < size.events; v += 1) {
    rows.calendar.push({
      id: id(),
      userId,
      title: `Event ${v}`,
      category: pick(['INTERVIEW', 'ONLINE_ASSESSMENT', 'TASK']),
      startsAt: new Date(now + (v - 4) * day),
    });
  }
  return rows;
}

async function insert(rows) {
  await prisma.company.createMany({ data: rows.companies });
  await prisma.opportunity.createMany({ data: rows.opportunities });
  await prisma.application.createMany({ data: rows.applications });
  await prisma.applicationEvent.createMany({ data: rows.events });
  if (rows.tasks.length) await prisma.task.createMany({ data: rows.tasks });
  if (rows.calendar.length) await prisma.calendarEvent.createMany({ data: rows.calendar });
}

async function addBallast(count) {
  log(
    `Ballast: ${count} other students' data, so the database is the size of ${count} accounts...`,
  );
  const started = performance.now();
  const size = { companies: 3, rolesPerCompany: 2, tasks: 8, events: 3 };
  const batch = 250;
  for (let done = 0; done < count; done += batch) {
    const n = Math.min(batch, count - done);
    const users = Array.from({ length: n }, () => ({
      id: id(),
      email: `load-ballast-${id()}${DOMAIN}`,
      name: 'Ballast',
      emailVerified: false,
    }));
    await prisma.user.createMany({ data: users });
    const merged = {
      companies: [],
      opportunities: [],
      applications: [],
      events: [],
      tasks: [],
      calendar: [],
    };
    for (const u of users) {
      const rows = studentRows(u.id, size);
      for (const key of Object.keys(merged)) merged[key].push(...rows[key]);
    }
    await insert(merged);
    if ((done / batch) % 8 === 0) log(`  ${done + n} / ${count}`);
  }
  log(`  done in ${((performance.now() - started) / 1000).toFixed(1)} s\n`);
}

async function cleanup() {
  log('Removing everything the load test made...');
  const { count } = await prisma.user.deleteMany({ where: { email: { endsWith: DOMAIN } } });
  log(`  ${count} accounts removed (and everything under them)\n`);
}

// ---- students who sign in ----------------------------------------------------------------------------------

async function signUpStudents(count) {
  log(`Signing ${count} students up through the API...`);
  const students = [];
  const queue = Array.from({ length: count }, (_, i) => i);
  async function worker() {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
      const email = `load-user-${Date.now()}-${i}-${id().slice(0, 6)}${DOMAIN}`;
      const res = await fetch(`${BASE}/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
        body: JSON.stringify({ email, password: PASSWORD, name: `Load Student ${i}` }),
      });
      if (!res.ok) throw new Error(`sign-up failed: ${res.status} ${await res.text()}`);
      const cookie = res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      const user = await prisma.user.findUniqueOrThrow({ where: { email } });
      await prisma.studentProfile.upsert({
        where: { userId: user.id },
        create: { userId: user.id, onboardingCompletedAt: new Date() },
        update: { onboardingCompletedAt: new Date() },
      });
      await insert(
        studentRows(user.id, { companies: 25, rolesPerCompany: 2, tasks: 60, events: 20 }),
      );
      // Open the board once, as every real student does: it files tasks made outside the board into
      // columns the first time, which is a one-off and not what a normal request costs.
      await fetch(`${BASE}/tasks/board`, { headers: { cookie } }).then((r) => r.arrayBuffer());
      students.push({ email, cookie, id: user.id });
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  log(`  each has 25 companies, 50 applications with history, 60 tasks and 20 events\n`);
  return students;
}

// ---- measuring ----------------------------------------------------------------------------------------------------

const MIX = [
  { name: 'dashboard', path: '/analytics/dashboard', weight: 25 },
  { name: 'applications list', path: '/applications', weight: 20 },
  { name: 'tasks board', path: '/tasks/board', weight: 15 },
  { name: 'today', path: '/tasks/today?tz=Asia/Kolkata', weight: 10 },
  { name: 'analytics', path: '/analytics/overview?period=30d', weight: 10 },
  { name: 'calendar upcoming', path: '/calendar/events/upcoming', weight: 5 },
  { name: 'preparation hub', path: '/preparation', weight: 5 },
  { name: 'placement memory', path: '/memory', weight: 5 },
  { name: 'companies list', path: '/companies', weight: 5 },
];
const TOTAL_WEIGHT = MIX.reduce((n, m) => n + m.weight, 0);
const choose = () => {
  let r = Math.random() * TOTAL_WEIGHT;
  for (const m of MIX) if ((r -= m.weight) < 0) return m;
  return MIX[0];
};

const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;

async function level(students, concurrency, seconds) {
  const samples = new Map(MIX.map((m) => [m.name, []]));
  const errors = new Map(MIX.map((m) => [m.name, 0]));
  const stop = performance.now() + seconds * 1000;
  const begun = performance.now();
  async function virtualStudent() {
    const me = pick(students);
    // People do not all click in the same millisecond: spread the first request over one think time.
    if (THINK > 0) await new Promise((r) => setTimeout(r, Math.random() * THINK));
    while (performance.now() < stop) {
      const call = choose();
      const t0 = performance.now();
      try {
        const res = await fetch(BASE + call.path, { headers: { cookie: me.cookie } });
        await res.arrayBuffer();
        samples.get(call.name).push(performance.now() - t0);
        if (!res.ok) errors.set(call.name, errors.get(call.name) + 1);
      } catch {
        errors.set(call.name, errors.get(call.name) + 1);
        samples.get(call.name).push(performance.now() - t0);
      }
      if (THINK > 0) await new Promise((r) => setTimeout(r, THINK * (0.5 + Math.random())));
    }
  }
  await Promise.all(Array.from({ length: concurrency }, virtualStudent));
  const elapsed = (performance.now() - begun) / 1000;
  const all = [...samples.values()].flat().sort((a, b) => a - b);
  const failed = [...errors.values()].reduce((a, b) => a + b, 0);
  return {
    concurrency,
    seconds: Math.round(elapsed),
    requests: all.length,
    perSecond: Math.round(all.length / elapsed),
    failed,
    p50: Math.round(percentile(all, 50)),
    p95: Math.round(percentile(all, 95)),
    p99: Math.round(percentile(all, 99)),
    endpoints: MIX.map((m) => {
      const s = samples.get(m.name).sort((a, b) => a - b);
      return {
        name: m.name,
        n: s.length,
        failed: errors.get(m.name),
        p50: Math.round(percentile(s, 50)),
        p95: Math.round(percentile(s, 95)),
        p99: Math.round(percentile(s, 99)),
      };
    }),
  };
}

async function queuedJobs(students, perStudent) {
  log(`Queued jobs: ${students.length} students each ask for ${perStudent} refreshes at once...`);
  const before = await prisma.jobRecord.count({
    where: { userId: { in: students.map((s) => s.id) } },
  });
  const accepted = [];
  const t0 = performance.now();
  await Promise.all(
    students.flatMap((s) =>
      Array.from({ length: perStudent }, async () => {
        const t = performance.now();
        const res = await fetch(`${BASE}/analytics/refresh`, {
          method: 'POST',
          headers: { cookie: s.cookie, 'content-type': 'application/json' },
          body: '{}',
        });
        await res.arrayBuffer();
        accepted.push({ status: res.status, ms: performance.now() - t });
      }),
    ),
  );
  const ok = accepted.filter((a) => a.status === 202);
  const sorted = ok.map((a) => a.ms).sort((a, b) => a - b);
  const enqueue = {
    asked: accepted.length,
    accepted: ok.length,
    p50: Math.round(percentile(sorted, 50)),
    p95: Math.round(percentile(sorted, 95)),
    seconds: Number(((performance.now() - t0) / 1000).toFixed(1)),
  };
  // How long until a worker has emptied the queue, if one is running.
  const deadline = performance.now() + 120_000;
  let remaining = ok.length;
  while (performance.now() < deadline) {
    remaining = await prisma.jobRecord.count({
      where: { userId: { in: students.map((s) => s.id) }, status: { in: ['QUEUED', 'RUNNING'] } },
    });
    if (remaining === 0) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const drained = remaining === 0;
  const total = await prisma.jobRecord.count({
    where: { userId: { in: students.map((s) => s.id) } },
  });
  return {
    ...enqueue,
    queued: total - before,
    drained,
    stillWaiting: remaining,
    drainSeconds: drained ? Number(((performance.now() - t0) / 1000).toFixed(1)) : null,
  };
}

// ---- run --------------------------------------------------------------------------------------------------------------

async function main() {
  if (args.cleanup && !args.run) {
    await cleanup();
    return;
  }
  const health = await fetch(`${BASE}/health`).catch(() => null);
  if (!health?.ok) throw new Error(`The API is not answering at ${BASE}.`);

  if (BALLAST > 0) await addBallast(BALLAST);
  const students = await signUpStudents(USERS);
  const results = [];
  for (const concurrency of LEVELS) {
    log(`Reading at ${concurrency} students at once for ${DURATION} s...`);
    // One short warm-up, so the first requests do not measure a cold connection pool.
    THINK = 0;
    await level(students, 10, 4);
    THINK = ASKED_THINK;
    const r = await level(students, concurrency, DURATION);
    results.push(r);
    log(
      `  ${r.requests} requests, ${r.perSecond}/s, p50 ${r.p50} ms, p95 ${r.p95} ms, p99 ${r.p99} ms, ${r.failed} failed`,
    );
  }
  const jobs = args['no-jobs'] ? null : await queuedJobs(students, 5);

  const total = await prisma.user.count();
  const applications = await prisma.application.count();
  const summary = {
    when: new Date().toISOString(),
    base: BASE,
    accountsInDatabase: total,
    thinkMs: ASKED_THINK,
    applicationsInDatabase: applications,
    ballast: BALLAST,
    students: USERS,
    durationSeconds: DURATION,
    results,
    jobs,
  };
  mkdirSync(resolve('scripts/load/results'), { recursive: true });
  const file = resolve('scripts/load/results', `${summary.when.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(summary, null, 2));

  log(
    `\nDatabase: ${total.toLocaleString()} accounts, ${applications.toLocaleString()} applications`,
  );
  log('\n| students at once | requests/s | p50 | p95 | p99 | failed |');
  log('| --- | --- | --- | --- | --- | --- |');
  for (const r of results)
    log(
      `| ${r.concurrency} | ${r.perSecond} | ${r.p50} ms | ${r.p95} ms | ${r.p99} ms | ${r.failed} |`,
    );
  const worst = results[results.length - 1];
  log(`\nBy endpoint at ${worst.concurrency} at once:`);
  log('| endpoint | requests | p50 | p95 | p99 | failed |');
  log('| --- | --- | --- | --- | --- | --- |');
  for (const e of worst.endpoints)
    log(`| ${e.name} | ${e.n} | ${e.p50} ms | ${e.p95} ms | ${e.p99} ms | ${e.failed} |`);
  if (jobs) {
    log(
      `\nQueued jobs: ${jobs.accepted} of ${jobs.asked} accepted in ${jobs.seconds} s (p95 ${jobs.p95} ms to accept)` +
        (jobs.drained
          ? `; the queue emptied in ${jobs.drainSeconds} s`
          : `; ${jobs.stillWaiting} still waiting after 120 s (is a worker running?)`),
    );
  }
  log(`\nRaw figures: ${file}`);
  const slow = results.filter((r) => r.p95 > 500);
  if (slow.length) {
    log(
      `\nNFR-001 NOT met at ${slow.map((r) => r.concurrency).join(', ')} at once (p95 over 500 ms).`,
    );
    process.exitCode = 1;
  } else {
    log('\nNFR-001 met: p95 within 500 ms at every level.');
  }
  if (!args.keep) await cleanup();
}

main()
  .catch((error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
