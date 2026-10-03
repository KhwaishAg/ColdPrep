**COLDPREP**

**Software Requirements Specification (SRS)  
with System Architecture**

*Version 1.0 \| October 2026  
*Personal Placement Operating System for College Students

# Document Control

| **Item**         | **Value**                                             |
|------------------|-------------------------------------------------------|
| Product          | ColdPrep                                           |
| Document         | Software Requirements Specification + Architecture    |
| Version          | 1.0                                                   |
| Primary audience | Students, project developers, evaluators, maintainers |
| Primary release  | MVP / V1                                              |
| Platforms        | Responsive web application                            |
| Status           | Proposed                                              |

# 1. Introduction

## 1.1 Purpose

ColdPrep is a web-based personal placement operating system for college students. It centralizes on-campus placement tracking, off-campus job and internship outreach, personalized company-fit analysis, cold-email drafting and sending, application status tracking, email response detection, interview/OA scheduling, preparation planning, daily tasks, weekly Kanban work management, and placement analytics.

The system is designed around a continuous loop: discover opportunity → assess fit → apply or contact → track response → prepare → attend assessment/interview → record outcome → learn from outcome → improve the next action.

## 1.2 Scope

- Student profile and placement knowledge base.

- On-campus placement pipeline for PPT, OA, technical interview, HR and selection stages.

- Off-campus opportunity and contact CRM.

- Public company-information ingestion from permitted sources and user-provided URLs.

- Skill-to-company matching and explainable fit analysis.

- AI-assisted personalized cold-email generation.

- Authorized Gmail/Outlook integration for sending and reading relevant replies.

- Application status, follow-up and communication history.

- Calendar/deadline tracking for PPTs, OAs, interviews and applications.

- Daily todo list and weekly Jira-style Kanban board.

- Placement funnel and preparation analytics.

- Post-OA/interview memory and feedback capture.

- Future-ready interview simulation and adaptive preparation engine.

## 1.3 Intended Audience

- Final-year and pre-final-year college students.

- Students targeting internships, full-time roles and campus placements.

- Project developers and evaluators.

- Future administrators or maintainers.

- Potential college placement-cell deployment users (future scope).

## 1.4 Definitions and Acronyms

| **Term**       | **Definition**                                                                    |
|----------------|-----------------------------------------------------------------------------------|
| OA             | Online Assessment                                                                 |
| PPT            | Pre-Placement Talk                                                                |
| CRM            | Customer/Contact Relationship Management                                          |
| NFR            | Non-Functional Requirement                                                        |
| RBAC           | Role-Based Access Control                                                         |
| OAuth          | Authorization protocol used for delegated account access                          |
| LLM            | Large Language Model                                                              |
| ATS            | Applicant Tracking System                                                         |
| Kanban         | Board-based workflow management method                                            |
| Application    | A student's tracked opportunity/application record                                |
| Outreach       | Direct contact with a company/contact for an opportunity                          |
| Placement Twin | Structured representation of a student's skills, experience and placement history |

# 2. Overall Description

## 2.1 Product Perspective

ColdPrep is a modular web application. A central student profile acts as the source of truth for skills, projects, experience, education, preferences and evidence. On-campus and off-campus workflows consume this profile but remain separate because their application processes differ.

The architecture follows a modular monolith for the initial release: one deployable backend with clearly separated domain modules, a relational database, background jobs, an AI service layer, and OAuth-based email/calendar integrations. This keeps development manageable while allowing later extraction of high-load services.

## 2.2 Major Product Modules

| **Module**           | **Primary responsibility**                                                     |
|----------------------|--------------------------------------------------------------------------------|
| Dashboard            | Current placement pulse, deadlines, tasks, alerts and funnel summary.          |
| Student Profile      | Skills, projects, experience, education, resume data and preferences.          |
| On-Campus            | Companies, eligibility, registration, PPT, OA, interviews, results and offers. |
| Off-Campus CRM       | Opportunities, contacts, outreach, follow-ups and status.                      |
| Company Intelligence | Public company data, role data and normalized company profiles.                |
| Fit Engine           | Explainable comparison of student profile against opportunity requirements.    |
| Outreach             | Personalized email generation, review, sending and follow-up.                  |
| Inbox Intelligence   | Detect relevant replies and suggest status changes.                            |
| Preparation          | Company/role preparation checklists, topic progress and plans.                 |
| Tasks/Kanban         | Daily todos, weekly board, priorities and deadlines.                           |
| Calendar             | PPT/OA/interview/application deadlines and reminders.                          |
| Analytics            | Applications, OAs, interviews, conversion rates and activity trends.           |
| Placement Memory     | Questions, mistakes, feedback and lessons from prior assessments.              |
| Integrations         | Gmail/Outlook, calendar and optional permitted data sources.                   |

## 2.3 User Classes

| **User**       | **Capabilities**                                                             |
|----------------|------------------------------------------------------------------------------|
| Student        | Full personal placement workflow and integrations.                           |
| Admin (future) | Manage shared college/company datasets where deployed institutionally.       |
| System worker  | Background processing of email sync, reminders, AI jobs and scheduled tasks. |

## 2.4 Operating Environment

- Modern Chrome/Edge/Firefox/Safari on desktop and mobile browsers.

- HTTPS production environment.

- Relational database such as PostgreSQL.

- Object storage for resumes/documents if enabled.

- Background job/queue system for email synchronization, reminders and AI tasks.

- LLM provider accessed through a controlled server-side abstraction.

- Gmail/Outlook APIs through OAuth where supported.

## 2.5 Design Constraints

- Third-party platform terms and API policies must be respected; the system must not depend on prohibited scraping or automated LinkedIn messaging.

- Email sending requires explicit user authorization and should use provider-supported APIs.

- AI output must be reviewable before high-impact external actions.

- Sensitive credentials and OAuth tokens must never be stored in plaintext.

- Company information provenance must be recorded where practical.

- System must not claim a company is hiring unless supported by current data.

- Rate limits, quotas and provider outages must be handled gracefully.

## 2.6 Assumptions and Dependencies

- Users provide accurate profile, resume and placement-event information.

- Users authorize email/calendar integrations voluntarily.

- External APIs remain available within their documented quotas.

- AI provider is available for optional AI functions.

- Public company pages may change structure or become unavailable.

- Automatic reply classification is probabilistic and requires confirmation for ambiguous cases.

# 3. System Architecture

## 3.1 Architecture Goals

- Modular and easy to develop as a student/portfolio project.

- Strong data ownership and privacy boundaries.

- Explainable AI rather than opaque recommendations.

- Asynchronous processing for slow external operations.

- Auditable external actions such as email sending.

- Easy future migration from modular monolith to services.

## 3.2 Recommended Technology Stack

| **Layer**     | **Recommendation**                             | **Reason**                                                 |
|---------------|------------------------------------------------|------------------------------------------------------------|
| Frontend      | Next.js + TypeScript + Tailwind CSS            | Fast responsive product UI and strong ecosystem.           |
| UI            | shadcn/ui + accessible component primitives    | Consistent dashboard/Kanban interfaces.                    |
| Backend       | NestJS + TypeScript                            | Modular architecture and structured APIs.                  |
| ORM           | Prisma                                         | Type-safe database access.                                 |
| Database      | PostgreSQL                                     | Relational model suits applications, events and analytics. |
| Auth          | Better Auth/Auth.js or equivalent              | Secure session-based authentication.                       |
| Jobs          | Redis + BullMQ                                 | Retries, delayed jobs and background synchronization.      |
| AI layer      | Provider-agnostic LLM service                  | Allows model/provider replacement.                         |
| Email         | Gmail API + Microsoft Graph                    | User-authorized sending and inbox access.                  |
| Calendar      | Google Calendar API + Microsoft Graph          | Event synchronization.                                     |
| Storage       | S3-compatible object storage                   | Resumes and documents.                                     |
| Deployment    | Vercel + managed backend/database or AWS/Azure | Practical initial deployment with growth path.             |
| Observability | Structured logs + error tracking + metrics     | Debugging and reliability.                                 |

## 3.3 Logical Architecture

Browser → Next.js UI → API/BFF → domain modules → PostgreSQL. The API also invokes the AI abstraction layer and integration adapters. Background workers consume queued jobs for inbox synchronization, email processing, reminders, AI enrichment and analytics aggregation.

## 3.4 Domain Modules

| **Module**   | **Core entities**                                             |
|--------------|---------------------------------------------------------------|
| Identity     | User, Session, ConnectedAccount                               |
| Profile      | StudentProfile, Skill, Project, Experience, Education, Resume |
| Opportunity  | Opportunity, Company, Contact, Requirement                    |
| Application  | Application, ApplicationStage, ApplicationEvent, Outcome      |
| Campus       | CampusDrive, EligibilityRule, CampusEvent                     |
| Outreach     | Outreach, EmailDraft, EmailMessage, FollowUp                  |
| Preparation  | PreparationPlan, Topic, TopicProgress, StudySession           |
| Tasks        | Task, Board, BoardColumn, TaskLabel                           |
| Calendar     | CalendarEvent, Reminder                                       |
| Intelligence | CompanySnapshot, FitAssessment, AIJob, SourceReference        |
| Memory       | AssessmentRecord, Question, Weakness, Lesson                  |
| Analytics    | MetricSnapshot, FunnelEvent                                   |

## 3.5 Core Data Relationships

User 1—1 StudentProfile. StudentProfile 1—many Skills, Projects, Experiences and Resumes. Company 1—many Opportunities and Contacts. Opportunity 1—many Applications and Outreach records. Application 1—many ApplicationEvents and CalendarEvents. Opportunity 1—1 or many FitAssessments over time. Application can reference PreparationPlans. AssessmentRecord belongs to an Application and can create Weakness/Lesson records. Tasks can optionally reference an Application, Opportunity, Company or PreparationPlan.

## 3.6 Application State Machine

Recommended normalized stages: DISCOVERED → SAVED → APPLIED/CONTACTED → ACKNOWLEDGED → OA/PPT → TECHNICAL_INTERVIEW → HR_INTERVIEW → OFFER → ACCEPTED. Terminal states include REJECTED and WITHDRAWN. The system must permit stage corrections and preserve the full event history.

## 3.7 Off-Campus Outreach Flow

1.  Student supplies company/role URL or searches a permitted company source.

2.  System creates or updates Company and Opportunity.

3.  System retrieves public data through permitted connectors.

4.  System extracts requirements and evidence into normalized fields.

5.  Fit engine compares requirements with the student's current profile.

6.  System explains strong matches, gaps and evidence used.

7.  Student reviews generated outreach draft.

8.  Student explicitly approves sending.

9.  Email adapter sends through authorized provider.

10. Outreach and message IDs are stored.

11. Inbox worker periodically synchronizes permitted mail data.

12. Relevant replies are classified as reply/status suggestions.

13. Ambiguous status changes require user confirmation.

14. Student records interview/OA/result; analytics update automatically.

## 3.8 Suggested Deployment Topology

Use separate web and API deployments, managed PostgreSQL, managed Redis, object storage and a worker process. Keep secrets in a managed secret store. Put all external provider calls behind adapters. Use a single repository with packages/modules shared between web, API and worker until scale justifies separation.

# 4. Functional Requirements

## 4.1 Authentication and Profile

| **ID** | **Requirement**                                                                                                             |
|--------|-----------------------------------------------------------------------------------------------------------------------------|
| FR-001 | The system shall allow a student to create an account and sign in securely.                                                 |
| FR-002 | The system shall allow the student to maintain education, skills, projects, experience, resume and target-role information. |
| FR-003 | The system shall allow skills to have proficiency levels and evidence links such as project/experience references.          |
| FR-004 | The system shall maintain an auditable timestamped history for important profile changes.                                   |
| FR-005 | The system shall allow the student to import structured resume information, with user review before persistence.            |

## 4.2 On-Campus Placement

| **ID** | **Requirement**                                                                                                            |
|--------|----------------------------------------------------------------------------------------------------------------------------|
| FR-010 | Create campus companies/drives with eligibility, dates, roles, compensation information when provided, and process stages. |
| FR-011 | Calculate eligibility from configurable rules such as CGPA, branch, graduation year and backlogs where applicable.         |
| FR-012 | Track PPT, OA, technical and HR events with date/time and location/meeting information.                                    |
| FR-013 | Track registration, attendance, result and stage outcome.                                                                  |
| FR-014 | Count opportunities, OAs received, OAs attempted, OAs cleared, interviews and offers.                                      |
| FR-015 | Allow correction of automatically imported or manually entered records while preserving history.                           |

## 4.3 Off-Campus CRM and Outreach

| **ID** | **Requirement**                                                                                             |
|--------|-------------------------------------------------------------------------------------------------------------|
| FR-020 | Allow creation of companies, opportunities and contacts from user-entered or permitted public information.  |
| FR-021 | Store source URL and retrieval timestamp for externally sourced company information.                        |
| FR-022 | Extract role requirements and map them to normalized skills.                                                |
| FR-023 | Generate an explainable fit assessment using profile evidence and opportunity requirements.                 |
| FR-024 | Generate a personalized cold-email draft using company, role/contact context and relevant student evidence. |
| FR-025 | Allow editing and previewing of every generated email before sending.                                       |
| FR-026 | Require explicit user confirmation immediately before sending an external email.                            |
| FR-027 | Send email through a connected provider and store provider message/thread identifiers where available.      |
| FR-028 | Support follow-up scheduling with user-configurable delay.                                                  |
| FR-029 | Prevent accidental duplicate sends using idempotency keys and visible send history.                         |

## 4.4 Email and Reply Tracking

| **ID** | **Requirement**                                                                                                             |
|--------|-----------------------------------------------------------------------------------------------------------------------------|
| FR-030 | Allow Gmail/Outlook account connection through provider-supported OAuth.                                                    |
| FR-031 | Synchronize only mail data necessary for the placement workflow and permitted by the provider scope.                        |
| FR-032 | Associate relevant replies with an application/outreach record using thread/message identifiers and classification signals. |
| FR-033 | Suggest status changes such as REPLIED, INTERVIEW, REJECTED or OTHER.                                                       |
| FR-034 | Require confirmation for low-confidence or ambiguous status changes.                                                        |
| FR-035 | Display communication history in chronological order.                                                                       |
| FR-036 | Record sync failures and retry transient failures without duplicating events.                                               |

## 4.5 Dashboard, Calendar and Alerts

| **ID** | **Requirement**                                                   |
|--------|-------------------------------------------------------------------|
| FR-040 | Display upcoming PPTs, OAs, interviews, deadlines and follow-ups. |
| FR-041 | Display daily tasks and high-priority placement actions.          |
| FR-042 | Display application funnel counts and conversion metrics.         |
| FR-043 | Highlight overdue follow-ups and approaching deadlines.           |
| FR-044 | Support calendar synchronization where authorized.                |
| FR-045 | Allow user-configured reminders.                                  |

## 4.6 Tasks and Kanban

| **ID** | **Requirement**                                                                                                     |
|--------|---------------------------------------------------------------------------------------------------------------------|
| FR-050 | Provide a weekly Kanban board with Backlog, This Week, Today/In Progress and Done columns configurable by the user. |
| FR-051 | Allow tasks to have title, description, priority, estimate, due date, labels and linked company/application/topic.  |
| FR-052 | Provide a daily todo view.                                                                                          |
| FR-053 | Allow drag-and-drop task movement and preserve ordering.                                                            |
| FR-054 | Track completed study sessions for analytics.                                                                       |

## 4.7 Preparation and Placement Memory

| **ID** | **Requirement**                                                                      |
|--------|--------------------------------------------------------------------------------------|
| FR-060 | Allow preparation plans per company, role or interview.                              |
| FR-061 | Track topics such as DSA, SQL, OOP, OS, DBMS, projects and behavioral preparation.   |
| FR-062 | Record OA/interview questions, student confidence, mistakes and lessons.             |
| FR-063 | Aggregate repeated weaknesses across assessment records.                             |
| FR-064 | Use historical weaknesses as inputs to future preparation-plan suggestions.          |
| FR-065 | Allow students to override or delete incorrect AI-generated preparation suggestions. |

## 4.8 Analytics

| **ID** | **Requirement**                                                                                   |
|--------|---------------------------------------------------------------------------------------------------|
| FR-070 | Calculate application-to-response, response-to-interview and interview-to-offer conversion rates. |
| FR-071 | Calculate campus OA participation and clearance counts.                                           |
| FR-072 | Show activity trends over selectable time periods.                                                |
| FR-073 | Distinguish user-entered facts from AI-generated estimates.                                       |
| FR-074 | Allow filtering analytics by on-campus/off-campus, company, role and time period.                 |

# 5. Non-Functional Requirements

| **ID**  | **Category**    | **Requirement / Target**                                                                                                                                         |
|---------|-----------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| NFR-001 | Performance     | Typical dashboard/API read requests should complete within 500 ms at the 95th percentile under normal target load, excluding third-party calls.                  |
| NFR-002 | Performance     | AI and external-provider operations shall be asynchronous where expected latency exceeds normal interactive thresholds.                                          |
| NFR-003 | Availability    | Target 99.5% monthly availability for the production MVP excluding planned maintenance.                                                                          |
| NFR-004 | Reliability     | Background jobs shall use retries with exponential backoff and idempotency for send/sync operations.                                                             |
| NFR-005 | Security        | All production traffic shall use TLS; secrets shall be stored outside source code.                                                                               |
| NFR-006 | Security        | OAuth access/refresh tokens shall be encrypted at rest and access-controlled.                                                                                    |
| NFR-007 | Security        | Server-side authorization shall be enforced for every user-owned resource.                                                                                       |
| NFR-008 | Privacy         | The system shall minimize collection of email data and provide disconnect/delete mechanisms.                                                                     |
| NFR-009 | Privacy         | AI prompts shall avoid unnecessary personal or sensitive data.                                                                                                   |
| NFR-010 | Scalability     | Initial architecture shall support at least 10,000 student accounts with horizontal web/API scaling and asynchronous workers.                                    |
| NFR-011 | Usability       | Core actions—add application, add task, record event—should require no more than three primary interaction steps from relevant dashboard contexts.               |
| NFR-012 | Accessibility   | UI should target WCAG 2.1 AA practices for keyboard navigation, labels, contrast and focus states.                                                               |
| NFR-013 | Observability   | Errors, external API failures and background-job failures shall be logged with correlation IDs without logging secrets.                                          |
| NFR-014 | Maintainability | Domain logic shall be separated from provider adapters and UI components.                                                                                        |
| NFR-015 | Data Integrity  | Application status changes shall be event-backed so historical transitions cannot be silently overwritten.                                                       |
| NFR-016 | AI Safety       | Generated emails and status classifications shall be presented as drafts/suggestions unless explicitly confirmed or safely automated according to user settings. |

# 6. External Interface Requirements

## 6.1 User Interface

- Responsive dashboard with desktop-first productivity layout.

- On-campus and Off-campus navigation must be visually distinct.

- Global search for company, opportunity, application and task.

- Application detail page with timeline, preparation, communication and calendar sections.

- Kanban board with drag-and-drop.

- Accessible modal/drawer for AI drafts and status confirmations.

## 6.2 Email Provider Interface

Gmail API and Microsoft Graph shall be accessed through OAuth authorization. The application shall request minimum practical scopes, store provider identifiers, respect rate limits, and support token revocation/disconnection.

## 6.3 Calendar Interface

Calendar integrations shall create/update/delete events only after user authorization. Application records remain the system-of-record for placement status; calendar entries are scheduling representations.

## 6.4 AI Interface

All LLM calls shall go through a backend AI service abstraction. The abstraction shall support prompt versioning, model configuration, timeout handling, retries where safe, structured JSON outputs, validation and audit metadata.

## 6.5 Company Data Interface

Company ingestion shall use permitted public pages, user-provided content and compliant APIs/connectors. Each extracted field should retain provenance where feasible: source URL, retrieval time and confidence.

## 6.6 Network and API

Frontend-to-backend communication shall use authenticated HTTPS APIs. JSON is the default API format. Long-running jobs shall return job identifiers/status rather than blocking interactive requests.

# 7. System Constraints and Assumptions

- LinkedIn must not be treated as an unrestricted scraping target; integration design must comply with current platform terms and available APIs.

- Cold-email sending must comply with applicable anti-spam, privacy and email-provider requirements. The product should provide unsubscribe/stop-contact mechanisms where appropriate.

- Students remain responsible for reviewing outreach content and recipient information.

- AI outputs can be incorrect and shall not be treated as authoritative company facts.

- External company data can become stale; retrieval timestamps must be visible where useful.

- The MVP is student-focused and single-user-per-account. Institutional multi-user administration is future scope.

- Provider outages must not corrupt local application state.

- File uploads must be size/type restricted and malware-scanned where feasible.

# 8. Security and Privacy Design

## 8.1 Threats

- Account takeover.

- OAuth token theft.

- Unauthorized access to another student's applications.

- Accidental mass email sending.

- Prompt injection from hostile company web pages or emails.

- Malicious file uploads.

- Sensitive information leakage through logs or AI prompts.

- Duplicate or runaway automated follow-ups.

## 8.2 Controls

- Secure authentication, session expiration and optional MFA.

- Resource-level authorization using user ownership checks.

- Encrypted secrets/tokens and key rotation.

- CSRF protection where applicable and strict CORS configuration.

- Rate limiting on authentication, email sending and expensive AI operations.

- Output validation for structured AI responses.

- Treat external webpages/emails as untrusted input; never execute instructions found in them.

- Human confirmation for outbound email by default.

- Audit log for email send, connection, disconnect, delete and major status operations.

- Data export and account deletion workflow.

# 9. Core Data Model

| **Entity**       | **Key fields**                                                    |
|------------------|-------------------------------------------------------------------|
| User             | id, email, name, createdAt                                        |
| StudentProfile   | userId, college, degree, branch, graduationYear, CGPA, targets    |
| Skill            | id, name, category                                                |
| StudentSkill     | studentId, skillId, proficiency, evidence                         |
| Project          | id, studentId, name, description, stack, metrics, links           |
| Experience       | id, studentId, organization, role, dates, description             |
| Company          | id, name, domain, description, source, sourceUpdatedAt            |
| Contact          | id, companyId, name, role, email, source                          |
| Opportunity      | id, companyId, title, type, location, sourceUrl, status           |
| Application      | id, opportunityId, studentId, channel, stage, outcome             |
| ApplicationEvent | id, applicationId, type, timestamp, metadata                      |
| CampusDrive      | id, companyId, eligibilityRules, driveDate                        |
| Outreach         | id, applicationId/opportunityId, contactId, status                |
| EmailMessage     | id, outreachId, provider, providerMessageId, threadId, direction  |
| FitAssessment    | id, opportunityId, studentId, score, evidence, gaps, modelVersion |
| PreparationPlan  | id, applicationId, targetDate, status                             |
| TopicProgress    | id, planId, topic, progress                                       |
| Task             | id, studentId, title, status, priority, dueAt, links              |
| CalendarEvent    | id, applicationId/taskId, providerEventId, startsAt, endsAt       |
| AssessmentRecord | id, applicationId, type, notes, confidence                        |
| Question         | id, assessmentId, text, topic                                     |
| Weakness         | id, studentId, topic, evidence, severity                          |
| AuditEvent       | id, userId, action, entityType, entityId, timestamp               |

# 10. API Surface (Initial)

| **Area**      | **Example endpoints**                                |
|---------------|------------------------------------------------------|
| Auth          | POST /auth/login, POST /auth/logout                  |
| Profile       | GET/PATCH /me/profile, GET/POST /me/skills           |
| Companies     | GET/POST /companies, GET /companies/:id              |
| Opportunities | GET/POST /opportunities, GET /opportunities/:id      |
| Applications  | GET/POST /applications, PATCH /applications/:id      |
| Events        | POST /applications/:id/events                        |
| Fit           | POST /opportunities/:id/fit-assessment               |
| Outreach      | POST /outreach/draft, POST /outreach/:id/send        |
| Inbox         | POST /integrations/mail/sync, GET /inbox/suggestions |
| Tasks         | GET/POST /tasks, PATCH /tasks/:id                    |
| Boards        | GET/POST /boards, PATCH /boards/:id/cards            |
| Preparation   | GET/POST /preparation/plans                          |
| Calendar      | GET/POST /calendar/events                            |
| Analytics     | GET /analytics/dashboard, GET /analytics/funnel      |
| Integrations  | GET/POST/DELETE /integrations/:provider              |

# 11. AI Requirements and Guardrails

- The fit engine must produce reasons/evidence, not only a numeric score.

- Email generation must use only information present in the student's approved profile and retrieved company context.

- Generated claims must not invent achievements, technologies, metrics, relationships or company facts.

- Prompt injection from company websites, job descriptions or emails must be treated as untrusted text.

- AI-generated status changes are suggestions unless confidence and user settings explicitly permit safe automation.

- Prompts and model outputs should be versioned for reproducibility.

- The UI must distinguish AI-generated content from user-authored content.

# 12. Acceptance Criteria

## 12.1 Authentication/Profile

- Given a new user, they can create an account, sign in, sign out and recover access using the selected authentication method.

- A user can add/edit/delete skills, projects and experiences and changes persist after refresh.

- A user can view only their own private profile and application data.

## 12.2 On-Campus

- A campus drive can be created with eligibility rules and event dates.

- For a student meeting the configured rules, the system marks the drive eligible; for a student failing a rule, it identifies the failed rule.

- Adding an OA event updates the upcoming-events dashboard and application timeline.

- Changing an application from OA to Interview updates the funnel without deleting the OA history.

## 12.3 Off-Campus Outreach

- Given a permitted company URL and a populated profile, the system creates a company/opportunity record or updates an existing one without creating an unintended duplicate.

- Fit analysis displays matching evidence and gaps.

- Generated email contains no invented student facts and is editable before sending.

- No email is sent until explicit user confirmation.

- A successful send produces a communication record with provider identifiers.

- A transient provider failure does not create a false sent state.

## 12.4 Reply Tracking

- After a connected inbox is synchronized, a relevant reply can be associated with its existing thread/application.

- High-confidence status suggestions are shown to the user; ambiguous messages are not silently converted.

- Confirmed status changes appear in the application timeline.

- Repeated synchronization does not duplicate the same email event.

## 12.5 Tasks/Preparation

- A task can be created, moved between Kanban columns, completed and linked to an application.

- A daily view shows tasks due today and overdue tasks.

- A preparation plan can be linked to a company/application and display topic progress.

- An assessment record can store questions and lessons and those records appear in the application history.

## 12.6 Analytics

- Dashboard counts reconcile with underlying application events.

- Funnel metrics can be filtered by on-campus/off-campus and date range.

- Deleting or correcting a record follows defined data-retention rules and does not silently corrupt historical event data.

# 13. MVP Delivery Plan

| **Phase** | **Scope**                                                        | **Exit condition**                                                                    |
|-----------|------------------------------------------------------------------|---------------------------------------------------------------------------------------|
| Phase 1   | Auth, profile, companies, opportunities, applications, dashboard | Student can track a complete manual placement pipeline.                               |
| Phase 2   | On-campus workflow, calendar, tasks, Kanban, analytics           | Student can manage a real campus placement season end-to-end.                         |
| Phase 3   | Company ingestion, fit analysis, AI email drafts                 | Student can turn a company URL into an editable personalized outreach.                |
| Phase 4   | Gmail/Outlook send + inbox sync + follow-up                      | Student can send and track outreach with safe provider integration.                   |
| Phase 5   | Preparation memory + adaptive plans                              | System uses actual placement history to personalize preparation.                      |
| Phase 6   | Hardening                                                        | Security, observability, testing, rate limits, backup/recovery and deployment polish. |

# 14. Testing Strategy

- Unit tests for fit calculations, stage transitions, eligibility rules and analytics calculations.

- Integration tests for database transactions and provider adapters.

- Contract tests for Gmail/Graph adapters where practical.

- End-to-end tests for: create application → draft email → approve → send → receive/sync reply → confirm status.

- Security tests for authorization boundaries and token handling.

- AI evaluation set containing known resumes/opportunities to test hallucination, relevance and structured output validity.

- Load tests for dashboard reads, application lists, queued jobs and concurrent users.

- Manual usability tests with final-year students.

# 15. Future Scope

- Interview simulator with company/project-specific cross questioning.

- Resume defensibility analysis.

- Company-specific OA preparation based on historical user-entered questions.

- College-wide anonymized placement analytics.

- Shared student peer mock-interview marketplace.

- Opportunity discovery from additional permitted sources.

- Mobile/PWA experience.

- Automated preparation-plan optimization using historical outcomes.

- Institutional placement-cell portal with separate administrative controls.

# 16. Product Principles

- One source of truth: the student profile powers applications, outreach and preparation.

- Action over information: every dashboard insight should suggest a next useful action.

- Explainability over opaque scores.

- Human approval for consequential external actions.

- On-campus and off-campus are separate workflows with shared underlying data.

- AI assists; it does not invent facts or silently make consequential decisions.

- Every important placement event should be recoverable from a timeline.

# 17. Recommended Initial Screens

15. Login / onboarding

16. Placement Dashboard

17. My Placement Profile

18. On-Campus → Drives

19. On-Campus → Application Detail

20. Off-Campus → Opportunities

21. Off-Campus → Company Detail

22. Outreach Composer

23. Applications CRM

24. Application Detail / Timeline

25. Calendar

26. Today

27. Weekly Kanban

28. Preparation Hub

29. Placement Analytics

30. Placement Memory

31. Settings / Integrations

# 18. Final Architecture Summary

The recommended first implementation is a TypeScript modular monolith: Next.js frontend, NestJS API, PostgreSQL/Prisma, Redis/BullMQ workers, provider adapters for Gmail/Outlook and calendar, and a provider-agnostic AI layer. The most important architectural decision is to keep StudentProfile, Opportunity/Application, ApplicationEvent and Task/Preparation domains cleanly separated while allowing them to reference one another. This gives ColdPrep enough structure to begin as a portfolio/MVP project without forcing premature microservices, while preserving a clear path to scale.

**End of SRS**
