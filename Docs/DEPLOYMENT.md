# ColdPrep — deployment and operations runbook

How to put ColdPrep on a real host, keep it running, back it up and get it back. Everything here is
free to run; the choices that cost nothing are marked. What was exercised on the development machine
and what only a real host can show is stated at the end (see "What has and has not been proven").

SRS §3.8: web, API and worker are separate deployments; Postgres, Redis and object storage are
managed or external; TLS everywhere; secrets from the environment, never from the repository.

## 1. What you need

| Need                    | Free choices                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| One machine for the app | Any Linux VM with Docker (Oracle Cloud Always Free, a spare PC at home, a university server)                    |
| A domain, two names     | `app.<domain>` and `api.<domain>` both pointing at the machine. A free subdomain service works                  |
| Postgres 17             | On the same machine (`--profile selfhost`), or a managed free tier (Neon, Supabase)                             |
| Redis 7                 | On the same machine (`--profile selfhost`), or a managed free tier (Upstash)                                    |
| Object storage          | Any S3-compatible bucket: Cloudflare R2 (10 GB free), Backblaze B2 (10 GB free)                                 |
| AI model                | Gemini's free tier, or a local Ollama (see `.env.example`)                                                      |
| Mailbox connection      | A Google Cloud OAuth client (free); Microsoft is optional                                                       |
| Password-reset email    | A Gmail app password over SMTP (free), or Brevo's or Resend's free tier                                         |
| Uptime watching         | `scripts/ops/uptime.mjs` from any other machine, or UptimeRobot's or Better Stack's free plan pointed at `/health` |

Only ports 80 and 443 are opened. Nothing else is published.

## 2. First deployment

```bash
git clone <your repository> coldprep && cd coldprep
cp deploy/.env.production.example deploy/.env      # fill every value in; see the comments in it
```

Generate each secret once and keep a copy **off this machine** (a password manager is fine):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

`ENCRYPTION_KEY` encrypts every stored email connection. A backup does not contain it; lose it and
every student has to reconnect their mailbox (nothing else is lost).

Then:

```bash
docker compose -f deploy/docker-compose.yml --env-file deploy/.env --profile selfhost up -d --build
```

Leave `--profile selfhost` off if Postgres and Redis are managed. The first start:

1. builds the images (a few minutes),
2. runs the `migrate` container, which applies the database migrations and exits,
3. starts the API and worker once the migration has finished,
4. starts the web app, and Caddy, which obtains HTTPS certificates for both names by itself.

Check it:

```bash
curl -s https://api.<domain>/health        # {"status":"ok", checks: database ok, queue ok}
curl -sI https://app.<domain>/             # 200 over HTTPS
curl -s https://api.<domain>/metrics       # 404: the proxy does not publish it, on purpose
```

Then sign up in the browser, finish onboarding, and add the Google redirect URI to your OAuth client:
`https://api.<domain>/integrations/google/callback`.

## 3. Upgrading

```bash
git pull
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d --build
```

Migrations run first and are additive; the API and worker restart afterwards. In-flight jobs are
given back to the queue and retried (they are idempotent, NFR-004). Take a backup before an
upgrade (section 5).

## 4. Monitoring (NFR-003, NFR-013)

- **Is it up?** `scripts/ops/uptime.mjs --url https://api.<domain>/health --every 60` writes one line a
  check to `uptime.jsonl`; `--report uptime.jsonl --days 30` states the availability and whether the
  99.5% target (NFR-003) was met. `--once` exits non-zero when unhealthy, for cron or a hosted
  monitor. `/health` is `ok`, `degraded` (the queue is down; reads still work) or `down` (no database).
- **What is it doing?** Both processes expose Prometheus-format metrics. The API's is at
  `/metrics` inside the network with `Authorization: Bearer $METRICS_TOKEN`; the worker's is at
  `worker:4001/metrics` inside the network. Scrape them with Prometheus, Grafana Agent or Grafana
  Cloud's free tier. Useful alerts:

  | Alert                   | Expression                                                                                         |
  | ----------------------- | -------------------------------------------------------------------------------------------------- |
  | API errors              | `sum(rate(coldprep_errors_total[5m])) > 0.1`                                                       |
  | Slow reads              | `histogram_quantile(0.95, sum by (le) (rate(coldprep_http_request_duration_seconds_bucket[5m]))) > 0.5` |
  | Queue not draining      | `coldprep_queue_jobs{state="waiting"} > 100` for 10 minutes                                        |
  | Jobs failing            | `increase(coldprep_jobs_total{outcome="failed"}[15m]) > 3`                                         |
  | Queue unreachable       | `coldprep_queue_reachable == 0`                                                                    |

- **Errors.** Every log line is JSON with a `correlationId`; a student quoting the id from an error
  message leads to the line. Logs carry no tokens, passwords or email bodies (NFR-013).
  `docker compose logs api worker | grep '"level":"error"'`.

## 5. Backup and restore (tested)

```bash
node scripts/ops/backup.mjs --out /backups --keep 14      # database dump + bucket files + manifest
node scripts/ops/restore.mjs /backups/<timestamp>         # into a scratch database, verified, dropped
```

Schedule the backup daily (cron: `15 3 * * * cd /srv/coldprep && node scripts/ops/backup.mjs --out
/backups --keep 14`) and copy `/backups` to a second place (another machine, or a bucket). A backup
holds students' data and is as sensitive as the database: restrict who can read it and encrypt the
copy that leaves the machine.

**A restore drill** is `restore.mjs <folder>` with no other flags: it makes `coldprep_restore`,
restores, checks the dump's checksum and compares every table's row count with the manifest, then
drops it. Do one after the first deployment and after any change to how you back up. To recover for
real: stop the API and worker, `restore.mjs <folder> --live`, copy `<folder>/files` back to the
bucket, start them again.

What a backup cannot restore: `ENCRYPTION_KEY` and the other secrets (section 2).

## 6. Routine tasks

| Task                                  | How                                                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Rotate the encryption key             | Add a new `ENCRYPTION_KEY`, set `ENCRYPTION_KEY_VERSION` +1, put the old one in `ENCRYPTION_KEYS_PREVIOUS`, restart, then run the rotation script (`apps/worker/src/scripts/rotate-keys.ts`, SRS 8.2) |
| Reset a forgotten password            | Set `SYSTEM_MAIL_URL` and `SYSTEM_MAIL_FROM`; students use "Forgot password" on the sign-in page            |
| Turn on virus scanning for uploads    | `docker compose -f deploy/docker-compose.yml --env-file deploy/.env --profile scan up -d clamav`, set `CLAMAV_HOST=clamav` and `UPLOAD_SCAN=required`           |
| Measure capacity                      | `pnpm load` on a copy of the stack (never production); see `Docs/PERFORMANCE.md`                            |
| Delete a student's data on request    | Settings → Privacy → Delete account (they do it themselves), or the same call as them                       |

## 7. What has and has not been proven

| Claim                                                        | Status                                                                                                         |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| The images build from the repository                         | Proven on the development machine: `api`, `worker`, `web` and `migrate` all build and run together (about 2 GB each)           |
| The API runs in production mode, rejects `/metrics` without a token, and limits sign-in attempts per address | Proven against production-mode containers: `/metrics` 401 without the token, sign-in answered 429 after ten wrong attempts from one address, a write claiming another site refused with 403                        |
| Backup and restore return every table as it was              | Proven: a drill on the development database restored 184,494 rows in 5.5 s and matched the manifest            |
| p95 within 500 ms at the table sizes of 10,000 accounts      | Proven on one laptop, one API process (`Docs/PERFORMANCE.md`)                                                   |
| HTTPS on a real domain, a certificate issued by Caddy        | **Not proven here.** Needs a host and two DNS names. Caddy's behaviour is standard; run section 2's checks    |
| A restore from a *production* backup                         | **Not proven here.** Do the drill in section 5 on the real host once                                           |
| 99.5% availability over a month                              | **Not provable here.** `uptime.mjs --report` gives the figure after a month of watching                       |
| A managed secret store                                       | **Not used.** Secrets are in `deploy/.env` (mode 600, never committed). A hosted secret manager can feed the same variables |
