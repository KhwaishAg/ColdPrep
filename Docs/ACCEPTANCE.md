# ColdPrep — acceptance criteria (SRS §12)

Every acceptance criterion in SRS §12, the test that proves it, and where no test can, the check
somebody has to make by hand. `packages/shared/src/acceptance-docs.spec.ts` opens each file named
below and looks for the words of the title, so this page cannot keep claiming a criterion is met after
its test is renamed or removed.

Evidence is written `file` — `words from the test's title`. Checks only a person can make are in
[USABILITY.md](USABILITY.md).

Status: **27 of 27 criteria have automated evidence. 26 are met in full. 1 is met in part:**
A-1.1 (recover access) — the flow works and says the same thing either way, but the reset email is
not delivered because ColdPrep has no outgoing mail service of its own that is free (D-072). See
"Gaps" at the end.

## 12.1 Authentication and profile

| ID    | Criterion                                                                          | Evidence                                                                                                                                                                                                          |
| ----- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-1.1 | A new user can create an account, sign in, sign out and recover access             | `apps/web/e2e/auth.spec.ts` — `a new student can create an account, sign out and sign back in`; `apps/web/e2e/auth.spec.ts` — `recovery asks for an email and says the same thing either way` (**part**, see Gaps) |
| A-1.2 | A user can add, edit and delete skills, projects and experiences, and they persist | `apps/web/e2e/profile.spec.ts` — `a project can be added, edited, survives a refresh, then deleted`                                                                                                               |
| A-1.3 | A user can view only their own private profile and application data               | `apps/api/test/authorization.spec.ts` — `returns each user their own record, not the other one`; `apps/api/test/security.spec.ts` — `every route`                                                                  |

## 12.2 On-campus

| ID    | Criterion                                                                                      | Evidence                                                                                                                                                                           |
| ----- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-2.1 | A campus drive can be created with eligibility rules and event dates                           | `apps/api/test/campus.spec.ts` — `creates the company, role, on-campus application and the default process`                                                                        |
| A-2.2 | A student meeting the rules is marked eligible; one failing a rule is told which rule failed | `apps/api/test/campus.spec.ts` — `names the rule that fails, and follows the profile`; `apps/web/e2e/on-campus.spec.ts` — `a student who meets the rules is eligible, and one who fails a rule is told which` |
| A-2.3 | Adding an OA event updates the upcoming-events dashboard and the application timeline          | `apps/web/e2e/on-campus.spec.ts` — `an OA reaches the dashboard, a result moves the stage, and a correction keeps history`; `apps/api/test/dashboard.spec.ts` — `adds an event that then shows as upcoming` |
| A-2.4 | Moving an application from OA to Interview updates the funnel and keeps the OA history        | `apps/api/test/campus.spec.ts` — `schedules, attends, clears, corrects and ends in an offer, losing no history`                                                                    |

## 12.3 Off-campus outreach

| ID    | Criterion                                                                                                 | Evidence                                                                                                                                                                                                                                  |
| ----- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-3.1 | A company URL and a profile create or update a company and opportunity, with no unintended duplicate      | `apps/api/test/ingestion.spec.ts` — `a changed page updates the same company and keeps the earlier snapshot`; `apps/web/e2e/applications.spec.ts` — `refuses a duplicate company by domain`; `apps/web/e2e/ingestion.spec.ts` — `a posting link adds the role` |
| A-3.2 | Fit analysis displays matching evidence and gaps                                                          | `apps/api/test/fit.spec.ts` — `scores from the rules, shows the evidence behind each match and each gap`; `apps/web/e2e/fit.spec.ts` — `shows the number beside its band, with the evidence and the gaps under it`                          |
| A-3.3 | A generated email contains no invented student facts and is editable before sending                       | `apps/api/test/mail.spec.ts` — `will not send an email with a claim that is not in the profile`; `packages/shared/src/eval.spec.ts` — `draft`; `apps/api/test/outreach.spec.ts` — `keeps each edit as a new version beside the one it came from` |
| A-3.4 | No email is sent until the user explicitly confirms                                                       | `apps/api/test/mail.spec.ts` — `sends nothing without a confirmation, or with one that is not valid for this student, this email or now`                                                                                                 |
| A-3.5 | A successful send produces a communication record with provider identifiers                              | `apps/api/test/mail.spec.ts` — `is sent by the worker, and recorded with the provider`                                                                                                                                                   |
| A-3.6 | A transient provider failure does not create a false sent state                                           | `apps/api/test/mail.spec.ts` — `a clear refusal leaves the email unsent and ready to try again, and says so`; `apps/api/test/mail.spec.ts` — `an outage after the request went out is NOT retried, and is not called sent`                |

## 12.4 Reply tracking

| ID    | Criterion                                                                                   | Evidence                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| A-4.1 | A relevant reply is associated with its thread, outreach, application and company          | `apps/api/test/inbox.spec.ts` — `is stored against its thread, outreach, application and company`                                        |
| A-4.2 | High-confidence suggestions are shown; ambiguous messages are not silently converted        | `apps/api/test/inbox.spec.ts` — `suggests what it is, with the words it rests on, and does not change anything`; `apps/api/test/inbox.spec.ts` — `is marked as needing a decision, with low confidence and nothing pre-chosen` |
| A-4.3 | Confirmed status changes appear in the application timeline                                 | `apps/api/test/inbox.spec.ts` — `confirming one writes the reply and the stage move to the timeline, and audits it`                      |
| A-4.4 | Repeated synchronisation does not duplicate the same email event                            | `apps/api/test/inbox.spec.ts` — `does not store anything twice when it looks again`                                                      |

## 12.5 Tasks and preparation

| ID    | Criterion                                                                                      | Evidence                                                                                                                                                       |
| ----- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-5.1 | A task can be created, moved between Kanban columns, completed and linked to an application    | `apps/web/e2e/tasks.spec.ts` — `a task can be created, linked to an application, edited, moved and deleted`                                                    |
| A-5.2 | A daily view shows tasks due today and overdue tasks                                           | `apps/api/test/tasks.spec.ts` — `shows what is due today and what is overdue, grouped by priority, and not what is later`                                      |
| A-5.3 | A preparation plan can be linked to a company or application and shows topic progress          | `apps/api/test/preparation.spec.ts` — `is made for an application: the company and role come with it, with the topics its round calls for`; `apps/api/test/preparation.spec.ts` — `finds the plans linked to an application` |
| A-5.4 | An assessment record stores questions and lessons, and appears in the application history      | `apps/api/test/memory.spec.ts` — `stores the questions, how it felt, the mistakes and the lessons`; `apps/api/test/memory.spec.ts` — `appears in the application`  |

## 12.6 Analytics

| ID    | Criterion                                                                                                  | Evidence                                                                                                                                                                                                         |
| ----- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-6.1 | Dashboard counts reconcile with the underlying application events                                          | `apps/api/test/dashboard.spec.ts` — `funnel and pulse match counts computed independently from the raw events`; `apps/api/test/analytics.spec.ts` — `rebuilds FunnelEvent from the history, and it agrees with the live figures` |
| A-6.2 | Funnel metrics can be filtered by on-campus / off-campus and by date range                                 | `apps/api/test/dashboard.spec.ts` — `filters the funnel by channel`; `apps/api/test/analytics.spec.ts` — `limits to a period, and a longer one reaches further back`                                              |
| A-6.3 | Deleting or correcting a record follows the retention rules and does not corrupt historical event data    | `apps/api/test/analytics.spec.ts` — `deleting a company removes its applications from the figures and nothing else`; `apps/api/test/analytics.spec.ts` — `archiving hides an application from lists but not from history`; `apps/api/test/security.spec.ts` — `deletion`; retention rules in `Docs/SECURITY.md` |

## Beyond the criteria

SRS §14 also asks for one end-to-end test from application to recorded result:
`apps/api/test/flow.spec.ts` — `runs from an application to a recorded result`. The 2026-10 evaluation
sets for drafts, relevance, replies and wording are `packages/shared/src/eval.spec.ts` and
`packages/ai/src/eval.spec.ts`; the provider contract is `packages/integrations/src/contract.spec.ts`;
load figures are in [PERFORMANCE.md](PERFORMANCE.md).

## Gaps

- **A-1.1, recover access (met in part).** A student can open "forgot password", enter an email and is
  told the same thing whether or not the account exists, and a reset link with no token explains
  itself. The email that carries the link is not sent: in development the link is written to the API
  log, and elsewhere nothing is delivered (D-072 chose to wait for a sender that is not a student's own
  mailbox). Until a sender is added, a student who loses their password cannot get back in on their
  own and the owner has to reset it in the database. Tracked in `Docs/PROGRESS.md` under Open items.
