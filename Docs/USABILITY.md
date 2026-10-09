# ColdPrep — usability sessions with final-year students

SRS §14 asks for manual usability tests with final-year students, and §12 criteria that no machine can
judge (is it clear? is it quick?) are checked here. This is a script for a 45-minute session with one
student at a time. Nothing here has been run with other students yet: the sessions are the owner's to
hold, and the results go in the table at the end.

## Before the session

- A fresh account, not the owner's. Seed data off (`pnpm db:seed` only for the demo account).
- The student's own resume as a PDF, one real company they would apply to, and, if they are willing, a
  Google account to connect (Settings → Email). If they will not, skip tasks 7–8 and mark them so.
- A screen recording or a second person taking notes. Do not help; write down where they stop.
- Tell them: "We are testing the app, not you. Say out loud what you expect before you click."

## Tasks (give one at a time, on paper)

Each task has a limit of **3 primary steps from the starting screen** where NFR-011 applies, and a time
that a first-time user should beat. "Stuck" is thirty seconds with no progress.

| #   | Task given to the student                                                         | Starting at       | Beat       | NFR-011: steps |
| --- | --------------------------------------------------------------------------------- | ----------------- | ---------- | -------------- |
| 1   | Create an account and finish onboarding with your own resume.                      | Sign-up           | 6 min      | n/a            |
| 2   | Add an application you already made to a company, as saved.                        | Dashboard         | 1 min      | ≤ 3            |
| 3   | Your college drive has an online test next Friday at 6 pm. Record it.              | Dashboard         | 1 min      | ≤ 3            |
| 4   | Add a task "revise DBMS", due tomorrow, and mark another one done.                 | Dashboard         | 1 min      | ≤ 3            |
| 5   | Say whether you are eligible for a drive that needs 7.5 CGPA and no backlogs.      | Campus            | 2 min      | n/a            |
| 6   | Paste a company website and tell me how well you fit and what is missing.          | Companies         | 3 min      | n/a            |
| 7   | Write a cold email to someone at that company, change a sentence, and send it.     | Company           | 4 min      | n/a            |
| 8   | A reply arrives. Find it, read what the app thinks it is, and decide.              | Inbox             | 2 min      | n/a            |
| 9   | Make a preparation plan for an interview next week; log 30 minutes of study.       | Preparation       | 3 min      | n/a            |
| 10  | Find out which round you lose people in, and what to practise next.                | Dashboard         | 2 min      | n/a            |
| 11  | Export your data, then delete the account.                                         | Settings          | 2 min      | n/a            |

## What to watch for

- Did they know where to click without reading? Where did they read a label twice?
- Did they notice that AI-written text is marked as such (UI §39)? Ask: "Who wrote this paragraph?"
- Did they understand the fit score as a reason and not a verdict? Ask: "What would you do with this?"
- Before sending the email, did they understand it would go from their own mailbox? Nothing should
  surprise them (FR-026).
- Did anything feel like it would be sent, deleted or changed without their say?
- On a phone: repeat tasks 2, 3 and 4 in a mobile browser.
- With a keyboard only: tasks 2 and 4. With the browser's text size at 150%: tasks 2 and 6.

## After each task, ask three questions

1. How sure were you that it worked? (1–5)
2. How hard was it? (1 easy – 5 hard)
3. What would you have called this button?

## Pass marks

The product is ready for a wider group when, across at least five students:

- Tasks 2, 3 and 4 are done in three steps or fewer by every student (NFR-011).
- No student is stuck for more than thirty seconds on tasks 1–9 without a screen telling them what to
  do next.
- No student sends an email they did not mean to send, or misreads a suggestion as a decision.
- Average "how sure" is at least 4 on every task.

## Record

| Date | Student (initials, year, branch) | Tasks done | Stuck at | Steps (2, 3, 4) | Quotes worth keeping | Changes made |
| ---- | -------------------------------- | ---------- | -------- | --------------- | -------------------- | ------------ |
|      |                                  |            |          |                 |                      |              |
