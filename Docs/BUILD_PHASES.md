# ColdPrep — Build Phases

The full SRS v1.0 and the full UI spec, split into buildable steps. Nothing is removed. The six phases are the ones in SRS §13; each is split into steps small enough for one Claude Code session, plus a Phase 0 for project setup.

- `FR-xxx`, `NFR-xxx` and `§n` refer to `docs/SRS.md`.
- `UI §n` refers to `docs/UI_SPEC.md`.
- The coverage tables at the end map every requirement and every UI section to a step.

## How to use this

Repo layout to start from:

```
CLAUDE.md
docs/SRS.md
docs/UI_SPEC.md
docs/BUILD_PHASES.md
```

Run one step per session, in order. Paste this, changing only the step number:

```
Read CLAUDE.md, docs/BUILD_PHASES.md, docs/SRS.md and docs/UI_SPEC.md.
Implement step <N.N> from docs/BUILD_PHASES.md, and only that step.

Before writing code, give me a short plan: the modules, endpoints, tables
and screens you will add, and any decision you need from me.

Build everything listed for the step. Do not cut, stub or simplify any
requirement. If something cannot be done as specified, stop and ask.

When finished: run lint, typecheck and tests, walk through the step's exit
condition and show me the result, update docs/PROGRESS.md, and commit.
Do not start the next step.
```

Short form: `CLAUDE.md` contains the same instructions, so you can simply type `next step` (or `do 2.1`) instead of pasting the prompt.

After each step, open the app and check the exit condition yourself before moving on.

## Before you start

Things only you can set up. None is needed until the step shown.

| What | Needed from |
|---|---|
| Current Node LTS, pnpm, Docker | Phase 0 |
| An LLM API key (any provider; the AI layer is provider-agnostic) | 1.2 |
| Google Cloud project: OAuth client, Calendar API and Gmail API enabled, your account added as a test user | 2.2 (calendar), 4.1 (mail) |
| Microsoft Entra app registration for Graph calendar and mail | 2.2 (calendar), 4.1 (mail) |
| Hosting: web host, API/worker host, managed Postgres, managed Redis, S3-compatible bucket, error-tracking account | 6.3 |

---

## Phase 0 — Foundation

No user features. Sets up everything later steps build on.

**Build**

- pnpm monorepo: `apps/web` (Next.js, TypeScript, Tailwind, shadcn/ui), `apps/api` (NestJS), `apps/worker` (BullMQ consumers), `packages/db` (Prisma), `packages/shared` (Zod schemas, enums, types). Stack per §3.2 and UI §47.
- `docker-compose.yml` with PostgreSQL, Redis and MinIO.
- Prisma schema for every entity in §3.4 and §9 with the relationships in §3.5, and the first migration.
- API baseline: env validation with secrets outside source (NFR-005); structured logs with correlation IDs and no secrets (NFR-013); global error handling; health endpoint; one NestJS module per domain with provider adapters kept separate (NFR-014); HTTPS-ready JSON API (§6.6).
- Job infrastructure: BullMQ queues, retry with exponential backoff, idempotency helper, and a job-status endpoint for long-running work (NFR-002, NFR-004, §6.6).
- Design system: colour tokens for light and dark as CSS variables (UI §3, §4), Inter and the weight scale (UI §5), buttons, cards, inputs and badges (UI §31), Lucide icons (UI §32), company logo/initials avatar (UI §33), animation timings (UI §35), toast (UI §38), skeleton loaders (UI §37), empty-state component (UI §36), AI-suggestion styling (UI §39), microcopy conventions (UI §40), and wrappers for the five data states (UI §48). Overall feel per UI §1, §2, §42, §49.
- App shell: global layout with 240px sidebar and 1440px max content width (UI §6); sidebar with every section and item, each routed to a page (UI §7); top bar with breadcrumb, search trigger, notifications, calendar indicator and avatar (UI §8); theme toggle; collapsible sidebar on tablet and bottom navigation on mobile (UI §34).
- Accessibility baseline: semantic HTML, focus rings, labels, contrast (UI §46, NFR-012).
- Seed script producing realistic, clearly labelled demo data (UI §43). Every later step extends it.
- Tooling: ESLint, Prettier, unit test runner, Playwright, CI running lint, typecheck and tests.
- Create `docs/PROGRESS.md` and `docs/DECISIONS.md`.

**Exit condition**

- `docker compose up -d` and `pnpm dev` start web, API and worker.
- Every sidebar route renders inside the shell in light and dark mode, at desktop, tablet and mobile widths.
- Migrations apply to an empty database. CI is green.

---

## Phase 1 — Auth, profile, companies, opportunities, applications, dashboard

SRS exit condition: the student can track a complete manual placement pipeline.

### 1.1 Identity and security baseline

**Build**

- FR-001: sign up, sign in, sign out and account recovery, with session expiry and optional MFA (§8.2).
- Server-side ownership check on every user-owned resource (NFR-007).
- CSRF protection, strict CORS, and rate limiting on authentication (§8.2).
- `AuditEvent` service and an audit log for sensitive actions (§8.2).
- Login screen (§17 screen list).
- Settings page with every section from UI §30 present: Profile, Email Accounts, Calendar, Notifications, AI Preferences, Privacy, Data Export, Delete Account. Profile and Privacy work now; the others are completed in 1.2, 2.2, 4.1 and 6.1.

**Exit condition**

- §12.1: a new user can create an account, sign in, sign out and recover access.
- A second test user cannot read or change the first user's data, proven by an automated test.

### 1.2 Profile, AI layer and onboarding

**Build**

- FR-002: education, skills, projects, experience, resume and target roles.
- FR-003: skill proficiency levels with evidence links to projects and experience.
- FR-004: timestamped history of important profile changes, visible to the user.
- FR-005: resume import with structured extraction and a review screen. Nothing is saved until the user confirms.
- AI service abstraction per §6.4: provider-agnostic, versioned prompts, model configuration, timeouts, safe retries, structured JSON output with schema validation, audit metadata, `AIJob` records. Runs through the queue (NFR-002). Prompts carry no unnecessary personal data (NFR-009).
- Object-storage adapter. Resume uploads are restricted by size and type and malware-scanned where feasible (§7).
- My Placement Profile screen.
- Four-step onboarding (UI §44): about you, targets, resume import with confirmation, connect your workflow. The connect buttons appear now and are wired in 2.2 and 4.1.
- First dashboard experience (UI §45).
- Settings → AI Preferences.

**Exit condition**

- §12.1: skills, projects and experiences can be added, edited and deleted, and persist after refresh.
- A resume upload produces extracted fields for review and saves only what was confirmed.
- Profile change history is visible.

### 1.3 Companies, opportunities and applications

**Build**

- CRUD for Company, Contact, Opportunity and Application from user-entered information (FR-020, manual path), with duplicate prevention by company domain.
- The application state machine in §3.6, including REJECTED and WITHDRAWN. Every change writes an `ApplicationEvent`; corrections preserve history (FR-015, NFR-015).
- Applications CRM screen and Companies screen, using TanStack Table.
- Application Detail with timeline and the tabs Overview, Timeline, Emails, Preparation, Notes (UI §21). Emails fills in at 4.2 and Preparation at 5.1.
- Off-Campus section with tabs Pipeline, Companies, Contacts, Outreach and the "+ Add Opportunity" and "Find Companies" actions (UI §17).
- Off-campus pipeline Kanban with drag and drop (UI §18).
- Company Detail page (UI §19): header, about, opportunity and requirements. The fit sections fill in at 3.2.

**Exit condition**

- An opportunity can be taken by hand from DISCOVERED to OFFER, with every step on the timeline.
- Correcting a stage adds an event and removes none.

### 1.4 Dashboard and global search

**Build**

- Dashboard header (UI §9) and the priority order in UI §41.
- Placement Pulse with the Placement Readiness figure and its tooltip (UI §10). It uses the inputs that exist so far and is completed in 5.3.
- Upcoming list with company avatar, event type, date, time, countdown and action button, colour-coded by type (UI §11, FR-040).
- Attention Required (UI §13, FR-043).
- Application funnel with the All / On-Campus / Off-Campus switch and conversion percentages (UI §14, FR-042).
- Command palette on Ctrl/⌘ K searching companies, applications, tasks, contacts and opportunities (UI §8, §6.1).
- Quick-add for application, task and event in no more than three steps from the dashboard (NFR-011).
- The Today section (UI §12) is added in 2.3.

**Exit condition**

- Dashboard counts reconcile with the underlying application events (§12.6).
- SRS Phase 1 exit: a complete manual placement pipeline can be tracked.

---

## Phase 2 — On-campus, calendar, tasks, Kanban, analytics

SRS exit condition: the student can manage a real campus placement season end to end.

### 2.1 On-campus

**Build**

- FR-010: campus drives with eligibility, dates, roles, compensation and process stages.
- FR-011: eligibility calculated from configurable rules (CGPA, branch, graduation year, backlogs), naming the failed rule when not eligible.
- FR-012: PPT, OA, technical and HR events with date, time and location or meeting link.
- FR-013: registration, attendance, result and stage outcome.
- FR-014: counts of opportunities, OAs received, OAs attempted, OAs cleared, interviews and offers.
- FR-015: corrections that preserve history.
- On-Campus page with summary counts and the Upcoming Drives table (UI §15).
- On-campus company detail with process stepper, events, preparation bars and checklist (UI §16). The bars show real data from 5.1.

**Exit condition**

- All four §12.2 criteria pass.

### 2.2 Calendar, reminders and the integrations framework

**Build**

- `CalendarEvent` and `Reminder`.
- Calendar page with Month, Week and Agenda views, category colours with icon and label, and the Upcoming panel (UI §23).
- FR-045: user-configured reminders, delivered by scheduled jobs; notifications in the top bar.
- Integrations framework: `ConnectedAccount`, OAuth connect, disconnect and token revocation for Google and Microsoft, tokens encrypted at rest (NFR-006), `/integrations/:provider` endpoints (§10).
- FR-044: Google Calendar and Microsoft Graph calendar adapters. Events are created, updated and deleted only after authorisation; ColdPrep stays the system of record (§6.3).
- Settings → Calendar and Notifications; onboarding step 4 calendar buttons wired.
- "Add to Calendar" on campus drive and application pages.

**Exit condition**

- A new OA event shows on the calendar, in the dashboard Upcoming list and in the connected Google or Microsoft calendar.
- Disconnecting revokes access and deletes stored tokens.
- A provider failure leaves local data unchanged (§7).

### 2.3 Tasks, Kanban and Today

**Build**

- FR-050: weekly board with the columns Backlog, This Week, Today, In Progress and Done, configurable by the user (UI §25).
- FR-051: title, description, priority, estimate, due date, labels and links to company, application or topic.
- FR-053: drag and drop with persisted ordering; quick add; keyboard shortcuts.
- FR-052: Today page with progress and the groups Must Do, Should Do, If I Have Time (UI §24).
- FR-054: completed study sessions recorded for analytics.
- FR-041: dashboard Today section with checkbox, title, category, estimate, linked company and priority, and the completion animation (UI §12).

**Exit condition**

- §12.5: a task can be created, moved between columns, completed and linked to an application.
- The daily view shows tasks due today and overdue tasks.

### 2.4 Analytics

**Build**

- FR-070: application-to-response, response-to-interview and interview-to-offer conversion rates.
- FR-071: campus OA participation and clearance counts.
- FR-072: activity trends over selectable periods.
- FR-073: user-entered facts visibly distinguished from AI-generated estimates.
- FR-074: filters for on-campus/off-campus, company, role and period.
- `MetricSnapshot`, `FunnelEvent` and an aggregation job.
- Analytics page: date selector, top metrics, Application Activity, Placement Funnel, On-Campus vs Off-Campus, Response Rate by company/category, Preparation Activity (UI §28).
- "What your data is telling you": observations computed from real data, never generic statements (UI §29). Extended in 5.3.

**Exit condition**

- All three §12.6 criteria pass.
- SRS Phase 2 exit: a real campus season can be managed end to end.

---

## Phase 3 — Company ingestion, fit analysis, AI email drafts

SRS exit condition: the student can turn a company URL into an editable personalised outreach.

### 3.1 Company intelligence

**Build**

- Ingestion from a user-provided URL, permitted public pages and pasted text (§6.5, FR-020). HTTP fetch and HTML parsing, with a headless browser for JavaScript-rendered pages; free, open-source tooling. `robots.txt` is respected.
- No LinkedIn scraping (§2.5, §7). LinkedIn information enters as pasted text.
- `CompanySnapshot` and `SourceReference`. FR-021: source URL, retrieval time and confidence stored and shown.
- FR-022: role requirements extracted and mapped to normalised skills.
- Fetched content treated as untrusted; the system never claims a company is hiring without supporting data (§2.5, §8, §11).
- Runs as a queued job with visible progress messages (§6.6, UI §37).
- "Find Companies" and "+ Add Opportunity" wired to ingestion (UI §17). Company Detail shows sourced About, links and requirements (UI §19).

**Exit condition**

- §12.3: a permitted URL plus a populated profile creates or updates a company and opportunity with no unintended duplicate.

### 3.2 Fit engine

**Build**

- FR-023: explainable fit assessment from profile evidence and opportunity requirements.
- `FitAssessment` with score, evidence, gaps and model version, kept over time (§3.5).
- Company Detail: Why You Fit, Potential Gaps and Your Match, always with the evidence behind any number (UI §19). Fit shown on pipeline cards (UI §18).

**Exit condition**

- §12.3: fit analysis displays matching evidence and gaps.

### 3.3 Outreach drafts and composer

**Build**

- FR-024: personalised cold-email draft from company, role, contact and student evidence.
- FR-025: every draft editable and previewable.
- `EmailDraft`. Generation follows every guardrail in §11. Drafts are suggestions (NFR-016).
- Outreach Composer with recipient panel, email editor and personalisation panel, and Save Draft, Preview and Send Email with the confirmation dialog (UI §20). Sending is connected in 4.1.
- Start the AI evaluation set of known resumes and opportunities (§14).

**Exit condition**

- §12.3: the generated email contains no invented student facts and is editable before sending.
- SRS Phase 3 exit: a company URL becomes an editable personalised draft.

---

## Phase 4 — Gmail/Outlook send, inbox sync, follow-up

SRS exit condition: the student can send and track outreach with safe provider integration.

### 4.1 Email connection and sending

**Build**

- FR-030: Gmail and Outlook connection through OAuth, with minimum practical scopes (§6.2). Settings → Email Accounts; onboarding step 4 mail buttons wired.
- FR-026: explicit confirmation immediately before every send.
- FR-027: send through the connected provider; store provider message and thread IDs in `Outreach` and `EmailMessage`.
- FR-029: idempotency keys and a visible send history.
- Rate limit and daily cap on sending to prevent accidental mass email (§8.1, §8.2). Audit log entry for every send.

**Exit condition**

- §12.3: no email is sent without confirmation; a successful send creates a communication record with provider IDs; a transient provider failure does not create a false sent state.

### 4.2 Inbox intelligence

**Build**

- FR-031: sync only the mail data the workflow needs, within provider scope (NFR-008).
- FR-032: replies matched to outreach and applications by thread and message ID plus classification signals.
- FR-033: suggested status REPLIED, INTERVIEW, REJECTED or OTHER, with confidence.
- FR-034: confirmation required for low-confidence or ambiguous suggestions (NFR-016).
- FR-035: communication history in chronological order, in the Application Detail Emails tab.
- FR-036: sync failures recorded; transient failures retried without duplicate events.
- Placement Inbox with All, Replies, Interviews and Follow-ups, the thread view and the suggestion panel with Confirm and Ignore (UI §22).
- Email content treated as untrusted input (§8, §11).

**Exit condition**

- All four §12.4 criteria pass.

### 4.3 Follow-ups

**Build**

- FR-028: follow-up scheduling with a user-configurable delay; `FollowUp` records and scheduled jobs.
- Overdue follow-ups on the dashboard and in the inbox Follow-ups tab (FR-040, FR-043).
- Protection against duplicate or runaway follow-ups: cancelled when a reply arrives, capped per contact (§8.1).
- Stop-contact mechanism (§7).

**Exit condition**

- The §14 end-to-end flow passes: create application → draft email → approve → send → sync reply → confirm status.
- SRS Phase 4 exit.

---

## Phase 5 — Preparation memory and adaptive plans

SRS exit condition: the system uses actual placement history to personalise preparation.

### 5.1 Preparation hub

**Build**

- FR-060: preparation plans per company, role or interview.
- FR-061: topics including DSA, SQL, OOP, OS, DBMS, projects and behavioural.
- `PreparationPlan`, `Topic`, `TopicProgress`. Progress is driven by completed tasks and study sessions.
- Preparation page with overall progress, topic bars and Upcoming Interviews with priorities (UI §26).
- Preparation bars and checklist on the on-campus company page (UI §16); Application Detail Preparation tab (UI §21).

**Exit condition**

- §12.5: a plan can be linked to a company or application and shows topic progress.

### 5.2 Placement Memory

**Build**

- FR-062: record OA and interview questions, confidence, mistakes and lessons.
- FR-063: repeated weaknesses aggregated across records.
- `AssessmentRecord`, `Question`, `Weakness`, `Lesson`.
- Placement Memory page with Add Question, Add Lesson and Add Weakness (UI §27).
- A short prompt to record the round after any OA or interview event passes.

**Exit condition**

- §12.5: an assessment record stores questions and lessons and appears in the application history.

### 5.3 Adaptive plans

**Build**

- FR-064: historical weaknesses feed future preparation-plan suggestions.
- FR-065: the student can override or delete any AI-generated suggestion.
- Suggested daily tasks from upcoming events and weaknesses, always overridable.
- Placement Readiness completed with preparation and historical inputs (UI §10).
- Analytics observations extended with preparation and memory data (UI §29).

**Exit condition**

- A new plan for an upcoming interview reflects weaknesses recorded earlier.
- SRS Phase 5 exit.

---

## Phase 6 — Hardening

SRS exit condition: security, observability, testing, rate limits, backup/recovery and deployment polish.

### 6.1 Security and privacy

**Build**

- Review against every threat in §8.1 and every control in §8.2. Fix gaps.
- Key rotation for encrypted tokens. Rate limits on expensive AI operations.
- Data export and account deletion; disconnect and delete for integrations (NFR-008). Settings → Privacy, Data Export, Delete Account completed (UI §30).
- Defined data-retention rules so deletions and corrections never corrupt history (§12.6).
- File-upload validation rechecked (§7).

**Exit condition**

- Each §8.1 threat has a named control and a test or documented check.

### 6.2 Testing

**Build** (§14)

- Unit tests: fit calculations, stage transitions, eligibility rules, analytics.
- Integration tests: database transactions and provider adapters.
- Contract tests for Gmail and Graph adapters where practical.
- End-to-end test of the full outreach flow.
- Security tests: authorisation boundaries and token handling.
- AI evaluation set covering hallucination, relevance and structured-output validity.
- Load tests: dashboard reads, application lists, queued jobs, concurrent users.
- Manual usability checklist for sessions with final-year students.

**Exit condition**

- Every §12 acceptance criterion is covered by an automated test or a recorded manual check.

### 6.3 Observability, performance and deployment

**Build**

- Error tracking and metrics on top of structured logs (§3.2, NFR-013).
- NFR-001: dashboard and API reads within 500 ms at p95, measured.
- NFR-010: load test showing headroom for 10,000 accounts with horizontal scaling and async workers.
- NFR-003: 99.5% availability target, with uptime monitoring.
- Backup and recovery, tested.
- Deployment per §3.8: separate web, API and worker deployments, managed Postgres and Redis, object storage, managed secret store, TLS (NFR-005).
- Full passes for accessibility (NFR-012, UI §46), responsive behaviour (UI §34) and data states (UI §48).

**Exit condition**

- Production is live over HTTPS; a restore from backup has been done once.
- SRS Phase 6 exit.

---

## Not built now

SRS §15, Future Scope, exactly as the SRS lists it: interview simulator, resume defensibility analysis, company-specific OA preparation, college-wide anonymised analytics, peer mock-interview marketplace, additional discovery sources, mobile/PWA, automated plan optimisation, placement-cell portal.

---

## Coverage

### Functional requirements

| Requirements | Step |
|---|---|
| FR-001 | 1.1 |
| FR-002, FR-003, FR-004, FR-005 | 1.2 |
| FR-010, FR-011, FR-012, FR-013, FR-014 | 2.1 |
| FR-015 | 1.3, 2.1 |
| FR-020 | 1.3 (manual), 3.1 (ingested) |
| FR-021, FR-022 | 3.1 |
| FR-023 | 3.2 |
| FR-024, FR-025 | 3.3 |
| FR-026, FR-027, FR-029 | 4.1 |
| FR-028 | 4.3 |
| FR-030 | 4.1 |
| FR-031, FR-032, FR-033, FR-034, FR-035, FR-036 | 4.2 |
| FR-040 | 1.4, 4.3 |
| FR-041 | 2.3 |
| FR-042 | 1.4 |
| FR-043 | 1.4, 4.3 |
| FR-044, FR-045 | 2.2 |
| FR-050, FR-051, FR-052, FR-053, FR-054 | 2.3 |
| FR-060, FR-061 | 5.1 |
| FR-062, FR-063 | 5.2 |
| FR-064, FR-065 | 5.3 |
| FR-070, FR-071, FR-072, FR-073, FR-074 | 2.4 |

### Non-functional requirements

| Requirement | Step |
|---|---|
| NFR-001 Performance | 6.3 |
| NFR-002 Async operations | 0, 1.2 |
| NFR-003 Availability | 6.3 |
| NFR-004 Job reliability | 0 |
| NFR-005 TLS and secrets | 0, 6.3 |
| NFR-006 Token encryption | 2.2 |
| NFR-007 Authorisation | 1.1 |
| NFR-008 Email data minimisation, disconnect/delete | 4.2, 6.1 |
| NFR-009 Prompt data minimisation | 1.2 |
| NFR-010 Scalability | 6.3 |
| NFR-011 Three-step actions | 1.4, every step |
| NFR-012 Accessibility | 0, every step, 6.3 |
| NFR-013 Observability | 0, 6.3 |
| NFR-014 Maintainability | 0 |
| NFR-015 Event-backed status | 1.3 |
| NFR-016 AI safety | 3.3, 4.2 |

### Other SRS sections

| Section | Step |
|---|---|
| §3.2 stack, §3.3–§3.5 architecture and data model, §9 entities | 0 |
| §3.6 state machine | 1.3 |
| §3.7 outreach flow | 3.1 → 4.3 |
| §3.8 deployment | 6.3 |
| §6.1 UI | 0 → 5.3 |
| §6.2 email interface | 4.1 |
| §6.3 calendar interface | 2.2 |
| §6.4 AI interface | 1.2 |
| §6.5 company data interface | 3.1 |
| §6.6 network and API | 0 |
| §7 constraints | 1.2, 2.2, 3.1, 4.3, 6.1 |
| §8 security and privacy | 1.1, 2.2, 3.1, 4.1, 4.2, 4.3, 6.1 |
| §10 API surface | built with each domain |
| §11 AI guardrails | 1.2, 3.1, 3.2, 3.3, 4.2 |
| §12 acceptance criteria | exit conditions of 1.1 → 5.2, verified in 6.2 |
| §14 testing | every step, completed in 6.2 |
| §15 future scope | not built now |
| §16 product principles | CLAUDE.md |
| §17 screens | 1.1 → 5.2 |

### UI spec

| Section | Step |
|---|---|
| UI §1 Product context, UI §2 Design philosophy | 0, CLAUDE.md |
| UI §3 Colour system, UI §4 Dark mode, UI §5 Typography | 0 |
| UI §6 Global layout, UI §7 Sidebar | 0 |
| UI §8 Top bar and command palette | 0 (bar), 1.4 (search) |
| UI §9 Dashboard, UI §10 Placement Pulse | 1.4, completed 5.3 |
| UI §11 Upcoming | 1.4 |
| UI §12 Today section | 2.3 |
| UI §13 Attention Required, UI §14 Application funnel | 1.4 |
| UI §15 On-campus, UI §16 On-campus company detail | 2.1, prep bars 5.1 |
| UI §17 Off-campus, UI §18 Off-campus pipeline | 1.3, ingestion 3.1 |
| UI §19 Company detail | 1.3, 3.1, 3.2 |
| UI §20 Outreach composer | 3.3, sending 4.1 |
| UI §21 Application detail | 1.3, tabs 4.2 and 5.1 |
| UI §22 Email and reply tracking | 4.2 |
| UI §23 Calendar | 2.2 |
| UI §24 Today page, UI §25 Weekly Kanban | 2.3 |
| UI §26 Preparation hub | 5.1 |
| UI §27 Placement Memory | 5.2 |
| UI §28 Analytics page, UI §29 Analytics insight | 2.4, extended 5.3 |
| UI §30 Settings | 1.1, 1.2, 2.2, 4.1, 6.1 |
| UI §31 Components, UI §32 Iconography, UI §33 Logos | 0 |
| UI §34 Responsive design | 0, every step, 6.3 |
| UI §35 Animations, UI §36 Empty states, UI §37 Loading states, UI §38 Toasts | 0, every step |
| UI §39 AI visual language, UI §40 Microcopy | 0, every step |
| UI §41 Dashboard priority order | 1.4 |
| UI §42 Overall visual feel | 0, CLAUDE.md |
| UI §43 Demo data | 0, every step |
| UI §44 Onboarding, UI §45 First dashboard experience | 1.2 |
| UI §46 Accessibility | 0, every step, 6.3 |
| UI §47 Engineering requirements | 0 |
| UI §48 Data states | 0, every step, 6.3 |
| UI §49 Final design rule | 0, CLAUDE.md |
