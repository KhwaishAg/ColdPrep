# COLDPREP — COMPLETE UI/UX DESIGN & FRONTEND PROMPT

## 1. PRODUCT CONTEXT

Build a polished production-quality web application called **ColdPrep**.

ColdPrep is a personal operating system for college students going through internship and placement season.

It combines:

* On-campus placement tracking
* Off-campus internship/job applications
* Company research
* Personalized cold outreach
* Email tracking
* OA/PPT/interview scheduling
* Preparation tracking
* Daily tasks
* Weekly Kanban board
* Placement analytics
* Interview/OA memory
* Career readiness

The product should feel like a **real startup product**, not a generated admin dashboard.

The design should communicate:

**calm + focused + intelligent + organized + trustworthy + ambitious**

The user should feel:

> "I finally know exactly what is happening with my placement season."

Do NOT make it feel like an AI chatbot.

AI is a capability inside the product, not the identity of the product.

---

# 2. DESIGN PHILOSOPHY

Use inspiration from the design language of:

* Linear
* Notion
* Raycast
* Stripe Dashboard
* Vercel
* Superhuman
* modern productivity applications

Do NOT copy any of them.

The interface should have:

* strong visual hierarchy
* generous whitespace
* subtle borders
* restrained shadows
* excellent typography
* compact but readable information density
* subtle animations
* meaningful data visualization
* consistent spacing
* excellent empty states

Avoid:

* excessive glassmorphism
* huge gradients
* glowing borders
* excessive rounded cards
* giant colorful icons
* emoji-heavy UI
* oversized headings
* unnecessary illustrations
* AI-looking purple gradients everywhere
* excessive use of cards inside cards
* generic "Welcome back, User!" dashboards

This should look like something a serious VC-backed productivity startup could ship.

---

# 3. COLOR SYSTEM

## LIGHT MODE

Primary background:

`#F8FAFC`

Main surface:

`#FFFFFF`

Secondary surface:

`#F1F5F9`

Primary text:

`#0F172A`

Secondary text:

`#64748B`

Muted text:

`#94A3B8`

Borders:

`#E2E8F0`

Primary accent:

`#2563EB`

Secondary blue:

`#38BDF8`

Light blue surface:

`#EFF6FF`

Success:

`#16A34A`

Warning:

`#F59E0B`

Danger:

`#EF4444`

Purple accent:

`#7C3AED`

The overall light-mode feeling should be:

**white + very subtle blue surfaces + blue actions + restrained purple accents.**

Do not use saturated blue everywhere.

Blue should primarily represent:

* actions
* progress
* selected states
* links
* important placement events

---

# 4. DARK MODE

Dark mode should NOT simply invert the light theme.

Use a sophisticated dark purple/indigo palette.

Background:

`#0B0A13`

Primary surface:

`#11101C`

Secondary surface:

`#171526`

Elevated surface:

`#1D1A2B`

Primary text:

`#F8FAFC`

Secondary text:

`#A8A3B8`

Muted text:

`#716C80`

Borders:

`#28243A`

Primary purple:

`#8B5CF6`

Bright purple:

`#A78BFA`

Blue-purple:

`#6366F1`

Soft purple surface:

`#1E1833`

Success:

`#22C55E`

Warning:

`#FBBF24`

Danger:

`#F87171`

Dark mode should feel:

**deep charcoal + subtle violet + indigo**

NOT:

**neon purple cyberpunk.**

Use purple primarily for:

* selected navigation
* important insights
* preparation progress
* AI-generated suggestions
* focus states

---

# 5. TYPOGRAPHY

Use:

**Inter** as the primary font.

Use font weights intentionally:

400 — body
500 — labels
600 — buttons/subheadings
700 — important metrics
800 — only major page headings

Avoid excessive bold text.

Dashboard numbers should be large but elegant.

Example:

`12`

should be visually stronger than:

`Applications`

but the label should remain easy to scan.

---

# 6. GLOBAL LAYOUT

Desktop layout:

```text
┌──────────────────────────────────────────────────────────┐
│ TOP BAR                                                  │
├──────────────┬───────────────────────────────────────────┤
│              │                                           │
│              │                                           │
│   SIDEBAR    │             MAIN CONTENT                  │
│              │                                           │
│              │                                           │
│              │                                           │
└──────────────┴───────────────────────────────────────────┘
```

Sidebar width:

approximately 240px.

Main content should have a maximum width around:

`1440px`

Do not make content stretch infinitely on large screens.

---

# 7. SIDEBAR

The sidebar is extremely important.

Top:

**ColdPrep**

Small minimal logo/icon.

Then navigation:

### OVERVIEW

* Dashboard
* Today
* Calendar

### PLACEMENT

* On-Campus
* Off-Campus
* Applications
* Companies

### PREPARATION

* Preparation
* Tasks
* Placement Memory

### INSIGHTS

* Analytics

Bottom:

* Settings
* Integrations
* Help

Use small clean line icons.

Do NOT put an icon beside every single tiny item unnecessarily.

The currently selected section should have:

* subtle light-blue background in light mode
* subtle purple background in dark mode
* blue/purple icon
* medium-weight text

---

# 8. TOP BAR

Top bar should remain minimal.

Left:

Page title / breadcrumb.

Right:

* Search
* Notifications
* Calendar indicator
* Profile avatar

Search should support:

```text
⌘ K
```

or

```text
Ctrl + K
```

Global search should search:

* companies
* applications
* tasks
* contacts
* opportunities

Add a command palette.

Example:

```text
┌────────────────────────────────────────┐
│ 🔍 Search anything...                  │
│                                        │
│ Recent                                 │
│ Amazon — Application                   │
│ Epsilon — Interview                    │
│ SQL Revision — Task                    │
│                                        │
│ ↑↓ Navigate     Enter Open     Esc     │
└────────────────────────────────────────┘
```

---

# 9. DASHBOARD

The dashboard should NOT be a collection of random charts.

It should answer four questions:

1. What is happening?
2. What needs my attention?
3. What should I do today?
4. How am I progressing?

---

## Dashboard Header

Show:

**Good morning, Khwaish**

Under it:

`Your placement season at a glance.`

Right side:

Current target:

`Software / AI / Data Roles`

Then a small date indicator.

---

# 10. PLACEMENT PULSE

Create one strong primary section.

Example:

```text
Placement Pulse

              74
        Placement Readiness

   Applications      Interviews
       27                 5

   OAs               Offers
       11                 1
```

Use a subtle circular progress indicator or clean horizontal progress.

Do NOT make the score look like a fake scientific measurement.

Label it:

**Placement Readiness**

with a small tooltip:

"Calculated from application activity, preparation progress, upcoming assessments and historical performance."

---

# 11. UPCOMING SECTION

Create a horizontal timeline/list:

```text
UPCOMING

TODAY
─────────────────────────────────────

10:00 AM
Epsilon
Online Assessment
                    [Prepare]

Tomorrow

09:30 AM
ZS Associates
Technical Interview
                    [Prepare]

Oct 8

Amazon
Technical Interview
                    [View]
```

Each event should have:

* company logo/initial
* event type
* date
* time
* countdown
* action button

Use different subtle colors for:

PPT → blue
OA → purple
Interview → orange
Offer → green

---

# 12. TODAY SECTION

This should be one of the most important parts of the dashboard.

Title:

**Today**

Subtitle:

`Your placement priorities for today.`

Tasks:

```text
□ Solve 2 Binary Search problems
  DSA · 45 min

□ Revise SQL JOINs
  SQL · 30 min

□ Prepare DriftWatch explanation
  Amazon · 30 min

□ Send 3 targeted outreach emails
  Off-campus · 20 min
```

Each task should show:

* checkbox
* title
* category
* estimated time
* linked company if applicable
* priority indicator

Completed tasks should animate subtly and move to the completed section.

---

# 13. ATTENTION REQUIRED

Create a compact section.

Examples:

```text
Attention Required

⚠ 3 follow-ups are overdue

⚠ Amazon interview in 2 days

⚠ SQL preparation hasn't been updated in 5 days

✓ 2 companies replied today
```

This should feel useful rather than alarming.

---

# 14. APPLICATION FUNNEL

Use a clean funnel visualization.

```text
Applied          42
     ↓
Shortlisted      18
     ↓
OA               12
     ↓
Interview         5
     ↓
Offer             1
```

Allow switching:

`All | On-Campus | Off-Campus`

Show conversion percentages.

Avoid giant pie charts.

---

# 15. ON-CAMPUS EXPERIENCE

On-Campus should have its own visual identity.

Header:

# On-Campus

Subtitle:

`Track every company visiting your campus.`

Top summary:

```text
Companies        OAs         Interviews       Offers
   18             11              5              1
```

Then:

## Upcoming Drives

Use a table/list hybrid.

Columns:

Company
Role
Eligibility
Date
Stage
Status

Example:

```text
Epsilon
Associate Software Engineer
Eligible ✓
Oct 5
OA
[View]

ZS Associates
Data Analysis Associate
Eligible ✓
Oct 7
PPT
[View]
```

---

# 16. ON-CAMPUS COMPANY DETAIL

Company page:

```text
← On-Campus

Epsilon
Associate Software Engineer

[Eligible ✓]       [Add to Calendar]

────────────────────────────────

PROCESS

PPT ───── OA ───── Technical ───── HR ───── Offer
          ●
        Current

────────────────────────────────

EVENTS

Oct 5
Online Assessment
10:00 AM

────────────────────────────────

PREPARATION

DSA             ████████░░
SQL             ██████░░░░
OOP             █████████░
Projects        ██████████
```

Right side:

**Preparation checklist**

---

# 17. OFF-CAMPUS EXPERIENCE

Off-campus should feel like a CRM.

Header:

# Off-Campus

Subtitle:

`Find opportunities. Build relationships. Create your own opportunities.`

Primary CTA:

**+ Add Opportunity**

Secondary:

**Find Companies**

Tabs:

`Pipeline | Companies | Contacts | Outreach`

---

# 18. OFF-CAMPUS PIPELINE

Use a polished Kanban board:

```text
DISCOVERED       CONTACTED        REPLIED       INTERVIEW       OFFER
──────────       ─────────        ───────       ─────────       ─────

Startup A        Company B        Company C     Company D       Company E
Startup F        Company G
```

Cards should be compact.

Each card:

```text
XYZ AI

AI Intern
Remote

Fit 82%

Contacted
2 days ago
```

---

# 19. COMPANY DETAIL PAGE

This is one of the most important screens.

Header:

```text
XYZ AI

AI / SaaS
Bangalore · Remote

[Website] [Careers]

────────────────────────────────────────────

ABOUT

Company description...

────────────────────────────────────────────

WHY YOU FIT

✓ Python + ML experience
✓ Relevant anomaly detection project
✓ React experience

POTENTIAL GAPS

! FastAPI not listed
! No production ML deployment evidence
```

Then:

## Opportunity

```text
AI Engineering Intern

Required:
Python
Machine Learning
FastAPI
AWS
```

Then:

## Your Match

Use:

**Strong alignment**

rather than overly artificial percentage scoring.

If using a percentage:

`82% Match`

but always show the evidence behind it.

---

# 20. OUTREACH COMPOSER

This must NOT look like a ChatGPT chat window.

Instead create a professional email editor.

Left:

### Recipient

```text
Rahul Sharma
AI Engineering
XYZ AI
rahul@xyz.com
```

Middle:

### Email

```text
Subject:
Interested in contributing to XYZ AI

Hi Rahul,

I came across XYZ AI while researching...

...
```

Right sidebar:

### Personalization

```text
Company signals

✓ AI product
✓ ML infrastructure
✓ Developer platform

Your relevant experience

✓ DriftWatch
✓ Threds internship
✓ Python / ML

Personalization strength

████████░░ 82%
```

Buttons:

**Save Draft**

**Preview**

**Send Email**

Before sending, show a confirmation:

> You're about to send this email from your connected account.

[Cancel] [Send]

---

# 21. APPLICATION DETAIL

Every application should have a timeline.

```text
XYZ AI
AI Engineering Intern

Status: Interview

────────────────────────────

TIMELINE

Oct 1
Application created

Oct 1
Cold email sent

Oct 3
Reply received

Oct 4
Interview scheduled

Oct 7
Technical interview
```

Tabs:

`Overview | Timeline | Emails | Preparation | Notes`

This should become the central screen for an individual application.

---

# 22. EMAIL / REPLY TRACKING

Create an inbox-style interface.

```text
Placement Inbox

All        Replies       Interviews       Follow-ups

XYZ AI
Interview invitation
Today · 10:24 AM

Epsilon
OA instructions
Yesterday

StartupX
Thank you for reaching out
Sep 30
```

When opening a message:

show the original thread and a right-side panel:

**Application**

XYZ AI — AI Intern

**Suggested status**

Interview

Confidence: High

[Confirm] [Ignore]

---

# 23. CALENDAR

Do not create a generic Google Calendar clone.

Make it placement-specific.

Views:

`Month | Week | Agenda`

Events use subtle category colors:

Blue → PPT
Purple → OA
Orange → Interview
Green → Offer
Gray → Task

On the right:

**Upcoming**

```text
Today
Epsilon OA — 10:00

Tomorrow
ZS Interview — 9:30

Oct 8
Amazon Interview — 11:00
```

---

# 24. TODAY PAGE

Make `/today` extremely focused.

Header:

# Today

`Thursday, October 3`

Then:

### Progress

`4 / 7 tasks complete`

Progress bar.

Sections:

**Must Do**

**Should Do**

**If I Have Time**

This is better psychologically than showing 25 tasks.

---

# 25. WEEKLY KANBAN

Create a Jira-inspired but much cleaner board.

Columns:

```text
BACKLOG | THIS WEEK | TODAY | IN PROGRESS | DONE
```

Task card:

```text
Prepare Amazon LP answers

Amazon
Behavioral
45 min

HIGH
```

Use keyboard shortcuts.

Allow:

* drag/drop
* quick add
* labels
* priorities
* due dates
* company linking
* task estimates

---

# 26. PREPARATION HUB

Header:

# Preparation

`Build the skills you actually need for your upcoming opportunities.`

Top:

```text
Overall Preparation

72%

DSA       ████████░░
SQL       ██████░░░░
OOP       █████████░
OS        ████░░░░░░
Projects  ██████████
HR        ███████░░░
```

Then:

## Upcoming Interviews

```text
Amazon
3 days

Priority:
DSA
Projects
Behavioral

[Start Preparation]
```

---

# 27. PLACEMENT MEMORY

This is a unique feature.

Header:

# Placement Memory

Subtitle:

`Remember what every assessment taught you.`

Cards:

```text
Amazon Interview

Questions:
• Explain your DriftWatch architecture
• Why Isolation Forest?
• Difference between GRU and LSTM

I struggled with:
System design explanation

Lesson:
Explain architecture from high-level → components → data flow.
```

Allow:

**Add Question**

**Add Lesson**

**Add Weakness**

---

# 28. ANALYTICS PAGE

This should look like a serious analytics product.

Header:

# Placement Analytics

Date selector:

`Last 30 days`

Top metrics:

```text
Applications       42
Response Rate      28%
Interview Rate     12%
Offer Rate          2%
```

Charts:

### Application Activity

Line chart.

### Placement Funnel

Horizontal funnel.

### On-Campus vs Off-Campus

Comparison.

### Response Rate

By company/category.

### Preparation Activity

Study time per week.

Do not overload the screen with charts.

Every chart must answer a useful question.

---

# 29. IMPORTANT ANALYTICS INSIGHT

Include a section:

## What your data is telling you

Example:

> Your response rate is higher for AI/ML internship outreach than general software roles.

Another:

> Most of your recent interview-stage applications came from opportunities where your project experience matched the job requirements.

These are **data-backed observations**, not fake motivational AI statements.

---

# 30. SETTINGS

Sections:

### Profile

### Email Accounts

```text
Google
Connected ✓

Microsoft
Not connected
[Connect]
```

### Calendar

### Notifications

### AI Preferences

### Privacy

### Data Export

### Delete Account

Make privacy settings extremely clear.

---

# 31. COMPONENT DESIGN SYSTEM

Use consistent components:

### Buttons

Primary:

Blue background, white text.

Secondary:

White/light gray with border.

Danger:

Red only when necessary.

Dark mode:

Purple primary action.

### Cards

Border:

`1px solid`

Very subtle radius:

`10–12px`

Do NOT use 24px+ rounded cards everywhere.

### Inputs

Height:

40–44px.

Subtle border.

Clear focus ring.

### Badges

Small and restrained.

Examples:

`OA`

`Interview`

`High Priority`

`Eligible`

Do not make every piece of information a colorful pill.

---

# 32. ICONOGRAPHY

Use **Lucide icons**.

Do not use emojis as primary interface icons.

Use:

Calendar
Mail
Building
Briefcase
Target
CheckCircle
Clock
Chart
Kanban
Search
Settings
Bell
ArrowUpRight
Sparkles only where AI functionality genuinely exists

Icons should generally be 16–20px.

---

# 33. LOGOS

Company logos should use:

* actual permitted company logo source where available
* otherwise company initials inside a clean avatar

Do not use random placeholder logos.

Example:

```text
[AM] Amazon
[EP] Epsilon
[ZS] ZS Associates
```

---

# 34. RESPONSIVE DESIGN

Desktop is the primary productivity experience.

Tablet:

* collapsible sidebar

Mobile:

* bottom navigation

Mobile navigation:

```text
Home
Today
Applications
Tasks
More
```

The Kanban board should become horizontally scrollable.

Do not simply shrink the desktop interface.

Re-design layouts for mobile.

---

# 35. ANIMATIONS

Use subtle animations only.

Examples:

* task completion check
* page transitions
* sidebar collapse
* Kanban drag
* modal appearance
* progress updates
* toast notifications

Animation duration:

approximately 150–250ms.

Do NOT use:

* bouncing cards
* floating elements
* excessive parallax
* animated gradients
* spinning AI graphics

The product should feel fast.

---

# 36. EMPTY STATES

Every empty state should be useful.

Instead of:

> No applications.

Use:

```text
No applications yet.

Your placement pipeline starts here.

[Add your first application]
```

Off-campus:

```text
No outreach yet.

Find a company that matches your skills
and start a conversation.

[Find Companies]
```

Today:

```text
You're clear for today.

No urgent placement tasks.
Enjoy the breathing room.
```

---

# 37. LOADING STATES

Never show blank screens.

Use skeleton loaders for:

* dashboard metrics
* application tables
* company profiles
* email threads
* analytics

AI operations should show meaningful progress.

Instead of:

> Loading...

show:

> Analyzing company requirements...

Then:

> Comparing against your experience...

Then:

> Preparing personalized draft...

---

# 38. TOAST NOTIFICATIONS

Use subtle bottom-right notifications.

Examples:

`✓ Application added`

`✓ Email draft saved`

`✓ Interview added to calendar`

`✓ Task completed`

Errors:

`Couldn't sync Gmail. Try again.`

Never use giant popup alerts for normal actions.

---

# 39. AI VISUAL LANGUAGE

AI should have a VERY restrained visual identity.

Use a subtle purple accent.

For example:

```text
✦ AI suggestion
```

or a tiny sparkle icon.

AI-generated content can have:

`#F5F3FF`

background in light mode.

Dark mode:

`#1E1833`

But don't surround the entire product with purple.

The product is **ColdPrep**.

AI is only one part of it.

---

# 40. MICROCOPY

Use intelligent, human language.

Avoid:

"Supercharge your career with AI!"

"Unlock your potential!"

"AI-powered career transformation!"

Instead:

"Your next important action."

"3 applications need attention."

"Interview in 2 days."

"You're prepared for the technical round."

"5 follow-ups are due."

This makes the product feel mature.

---

# 41. DASHBOARD PRIORITY ORDER

The dashboard should follow this visual hierarchy:

1. Upcoming deadlines
2. Today's actions
3. Placement funnel
4. Applications requiring attention
5. Preparation progress
6. Analytics

Do not put analytics above immediate actions.

The user comes to ColdPrep because they need to **act**, not admire charts.

---

# 42. OVERALL VISUAL FEEL

LIGHT MODE:

Think:

**clean white workspace + pale blue surfaces + navy text + blue actions + occasional purple AI accents.**

DARK MODE:

Think:

**deep charcoal + midnight indigo + soft violet + lavender highlights.**

The interface should feel calm at 11 PM when a student is stressed about placements.

It should NOT feel like a gaming dashboard.

---

# 43. IMPORTANT PRODUCT DETAIL

Do not create fake data everywhere.

Create realistic demo data for:

* Amazon
* Microsoft
* Google
* Epsilon
* ZS Associates
* startups
* AI/ML internships

But clearly structure it as demo/sample data.

The interface should demonstrate the product using realistic placement scenarios.

---

# 44. FIRST-TIME ONBOARDING

After signup, don't immediately dump the user onto the dashboard.

Use a 4-step onboarding:

### Step 1

Tell us about yourself.

* College
* Degree
* Branch
* Graduation year
* CGPA

### Step 2

What are you targeting?

* Internship
* Full-time
* Both

Roles:

* Software
* AI/ML
* Data
* Web
* Other

### Step 3

Import your profile.

Upload resume.

Extract:

* skills
* projects
* experience

Show everything for confirmation.

### Step 4

Connect your workflow.

Optional:

* Gmail
* Outlook
* Google Calendar
* Microsoft Calendar

Then:

**Build My Placement Dashboard →**

---

# 45. FIRST DASHBOARD EXPERIENCE

After onboarding, generate:

```text
Your ColdPrep is ready.

We've identified:

18 skills
3 projects
1 internship
12 target roles

Your first priority:

Complete your placement profile.

[Review Profile]
```

Do not overwhelm new users.

---

# 46. ACCESSIBILITY

Ensure:

* keyboard navigation
* visible focus states
* proper labels
* sufficient contrast
* semantic HTML
* accessible dialogs
* accessible tables
* screen-reader-friendly status indicators

Never communicate status using color alone.

For example:

Interview:

purple + calendar icon + "Interview"

not just purple.

---

# 47. ENGINEERING REQUIREMENTS FOR UI

Use:

* TypeScript
* Next.js
* Tailwind CSS
* shadcn/ui
* Lucide icons
* Recharts for analytics
* TanStack Table where appropriate
* dnd-kit for Kanban
* React Hook Form + Zod for forms

Build reusable components.

Suggested structure:

```text
components/
├── layout/
├── navigation/
├── dashboard/
├── applications/
├── companies/
├── outreach/
├── preparation/
├── tasks/
├── calendar/
├── analytics/
├── memory/
├── ai/
└── shared/
```

Do NOT place the entire application in one giant page component.

---

# 48. DATA STATES

Every page must handle:

1. Loading
2. Empty
3. Populated
4. Error
5. Offline/connection failure where relevant

Do not design only the happy path.

---

# 49. FINAL DESIGN RULE

The most important rule:

**Do not make ColdPrep look AI-generated.**

Avoid the visual patterns commonly produced by AI website generators:

* excessive gradients
* purple-blue gradient backgrounds
* giant rounded rectangles
* excessive glassmorphism
* floating 3D objects
* huge centered hero sections
* excessive "✨ AI-powered" labels
* cards inside cards inside cards
* meaningless decorative charts

Instead:

**Make it feel like a tool that a serious final-year student would open every morning during placement season.**

It should be information-dense without feeling cluttered.

It should feel fast.

It should feel calm.

It should make the user immediately understand:

> **What opportunities do I have?**
>
> **What is happening next?**
>
> **What do I need to do today?**
>
> **Where am I losing opportunities?**
>
> **How prepared am I?**

That is the visual identity of ColdPrep.
