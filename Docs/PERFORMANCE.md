# ColdPrep — performance and capacity

How fast ColdPrep answers, how much it can carry, and how those figures were measured, so they can be
measured again. Requirements: NFR-001 (p95 of typical reads within 500 ms under normal target load),
NFR-010 (at least 10,000 student accounts, with horizontal API scaling and asynchronous workers),
NFR-002 (slow work is queued).

## How it is measured

```
pnpm build
pnpm load                                                       # the default run
pnpm load -- --users 50 --levels 50,100,200,250 --think 3000    # the run reported below
```

`scripts/load/run.mjs` makes a separate Postgres database (`coldprep_load`), migrates it, starts an
API on port 4100 and a worker against it (Redis database 2), runs `scripts/load/load-test.mjs`, and
removes the database and both processes afterwards. It never touches the development data.
`load-test.mjs`:

1. Fills the database with **10,000 other students' data** (companies, roles, applications with
   history, events, tasks, calendar entries) so every table is the size it would be at the NFR-010
   target and not empty.
2. Signs 50 students up through the real API, each with 25 companies, 50 applications, 60 tasks and 20
   events, and opens each one's task board once.
3. Has N virtual students read the application at once for 25 s with a weighted mix of the nine
   screens' endpoints (dashboard 25, applications 20, tasks board 15, today 10, analytics 10, and the
   rest at 5 each), recording every response time. After each request a virtual student pauses for
   `--think` ms (±50%); with `--think 0` they do not pause, which is a stress test.
4. Has every student ask for five analytics refreshes at once and times how long the queue takes to
   empty.

All of it ran on one laptop (AMD Ryzen 7 7435HS, 16 threads, 24 GB) which was also running Postgres,
Redis, the API, the worker and the load generator. One API process. These figures are therefore a
floor for a real deployment, which would have the database on its own machine.

## Results: 10,050 accounts, 62,500 applications

### Students working at a normal pace (a click about every 3 s)

| students at once | requests/s | p50   | p95    | p99    | failed |
| ---------------- | ---------- | ----- | ------ | ------ | ------ |
| 50               | 15         | 26 ms | 54 ms  | 65 ms  | 0      |
| 100              | 28         | 26 ms | 68 ms  | 105 ms | 0      |
| 200              | 56         | 40 ms | 142 ms | 272 ms | 0      |
| 250              | 69         | 64 ms | 306 ms | 517 ms | 0      |

**NFR-001 is met**: p95 is within 500 ms at every level up to 250 students at once on one API
process. The slowest screen at 200 at once is the dashboard (p95 about 220 ms).

### Stress: students who never pause (`--think 0`)

| students at once | requests/s | p50    | p95     | failed |
| ---------------- | ---------- | ------ | ------- | ------ |
| 10               | 91         | 86 ms  | 186 ms  | 0      |
| 50               | 82         | 393 ms | 933 ms  | 0      |
| 100              | 81         | 817 ms | 2044 ms | 0      |

One API process saturates at about **80–90 requests per second** (about 11 ms of work per request on
average, mostly the database). Beyond that nothing fails but requests wait in line, so p95 climbs.
This is the capacity limit of one process, not a defect in any one query: the dashboard is the
heaviest at about 25 ms each. Real students pause, so 80 requests/s serves roughly 250 students working
at once, and a 10,000-account deployment where 2–3% are on the screen at a time sits inside it.

### Queued work (NFR-002)

250 refresh requests (50 students × 5) at once were all accepted with a job id in 1.6 s; the worker
emptied the queue in 31 s, none failed or were lost.

## What this does and does not show

- **Met**: NFR-001 at the table sizes of NFR-010, on one process, with the database on the same laptop.
- **Met in design, measured in part**: NFR-010 horizontal scaling. Sessions, jobs, per-student limits and sign-in pauses are all in Postgres or Redis, so a second
  process behind a load balancer raises the ceiling above. The one in-memory counter is Better Auth's
  per-IP request limiter, which then counts per process (limits become looser, not broken). This has
  not been measured because it needs more than one machine to mean anything.
- **Not measured**: a real deployment's network latency, TLS, or a managed database. Re-run `pnpm load`
  against that stack once it exists (see `Docs/DEPLOYMENT.md`).
- A first visit to the task board files tasks that were made outside the board into columns. That is
  a one-off per student (about 1.3 s for 60 tasks) and is excluded by opening the board once before
  measuring; it is not what a normal request costs.

Raw figures from the runs above are in `scripts/load/results/`.
