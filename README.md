# ColdPrep

A placement operating system for a college student: track on-campus drives and off-campus
applications, research companies, check how well you fit a role, draft and send cold emails, and
prepare using what actually happened in your earlier rounds.

**Status:** feature complete and covered by automated tests. It has not been deployed to a public
server yet, and sending and reading mail has been tested against a stand-in mailbox rather than a
real Gmail or Outlook account.

## What it does

| Area             | Features                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------- |
| Applications     | Companies, roles and a pipeline with a full history; import from a CSV spreadsheet                                  |
| On-campus        | Drives with eligibility rules that say which rule you fail, rounds, results                                         |
| Research and fit | Reads a company or job page you give it; shows the evidence behind each match and each gap; turns a gap into a task |
| Outreach         | Drafts emails using only facts from your profile; nothing is sent without your confirmation                         |
| Inbox            | Matches replies to applications and suggests what they mean; you decide; follow-up reminders                        |
| Planning         | Calendar, tasks and a Kanban board, a Today view, a weekly review                                                   |
| Preparation      | Study plans, records of what you were asked, and suggestions based on your weak areas                               |
| Analytics        | Funnel and response figures counted from your own records                                                           |

AI is optional and provider-agnostic (a free Gemini key or a local Ollama both work). AI-written
text is marked as such.

## Tech stack

Next.js, TypeScript and Tailwind CSS on the front; NestJS, Prisma and PostgreSQL behind it; Redis
and BullMQ for background jobs; S3-compatible storage for files.

```
apps/web        Next.js interface
apps/api        NestJS API, one module per area
apps/worker     background jobs: mail sync, reminders, AI, analytics
packages/db     Prisma schema, migrations, seed data
packages/shared schemas, rules and types used by all three
packages/ai, packages/ingestion, packages/integrations
deploy/         production Dockerfile and compose file
Docs/           requirements, decisions and runbooks
```

## Run it locally

You need Node 22 or newer, [pnpm](https://pnpm.io) and Docker.

1. Install the packages.

   ```bash
   pnpm install
   ```

2. Create your settings file.

   ```bash
   cp .env.example .env
   ```

   Replace `BETTER_AUTH_SECRET` and `ENCRYPTION_KEY` with two different values from:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
   ```

3. Start PostgreSQL, Redis and file storage.

   ```bash
   docker compose up -d
   ```

4. Set up the database.

   ```bash
   pnpm db:generate
   ```

   ```bash
   pnpm db:migrate:deploy
   ```

5. Build once, so the shared packages exist.

   ```bash
   pnpm build
   ```

6. Start the app, then open http://localhost:3000 and create an account.

   ```bash
   pnpm dev
   ```

The AI features and the Gmail, Outlook and calendar connections need keys of your own;
`.env.example` explains each one. Everything else works without them.

**Windows note:** if the app cannot reach the database while the containers are healthy, use
`127.0.0.1` instead of `localhost` in `DATABASE_URL`, `REDIS_URL` and `S3_ENDPOINT`.

## Tests

With the containers running:

```bash
pnpm lint
```

```bash
pnpm typecheck
```

```bash
pnpm test
```

Browser tests use Playwright: `pnpm test:e2e`.

## Deployment

[Docs/DEPLOYMENT.md](Docs/DEPLOYMENT.md) covers a quick public address through a tunnel, a
single-server install with automatic HTTPS, monitoring, and backup and restore.

## Documentation

| Document                            | Contents                                              |
| ----------------------------------- | ----------------------------------------------------- |
| [Requirements](Docs/SRS.md)         | What the product has to do                            |
| [UI specification](Docs/UI_SPEC.md) | How it should look and behave                         |
| [Progress](Docs/PROGRESS.md)        | What was built, step by step                          |
| [Decisions](Docs/DECISIONS.md)      | Why things are the way they are                       |
| [Security](Docs/SECURITY.md)        | Threats, controls and the tests behind them           |
| [Acceptance](Docs/ACCEPTANCE.md)    | Each acceptance criterion and the test that proves it |
| [Performance](Docs/PERFORMANCE.md)  | Load test results with 10,000 accounts                |
