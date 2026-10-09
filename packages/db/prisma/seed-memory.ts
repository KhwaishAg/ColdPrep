import type { PrismaClient } from '../generated/prisma';
import {
  roundTitle,
  weaknessKey,
  type AssessmentType,
  type WeaknessEvidence,
} from '@coldprep/shared';

/**
 * Demo Placement Memory (step 5.2): three rounds on three demo applications, one weakness that
 * has come up in two of them, and one interview that has just happened and is waiting to be
 * recorded, so the page, the repeated-weakness list and the "How did it go?" prompt all open on
 * something real. Everything is `isDemo`, so real records are never mixed up with it.
 */
const DAY = 86_400_000;

const ROUNDS: {
  type: AssessmentType;
  daysAgo: number;
  confidence: 'LOW' | 'MEDIUM' | 'HIGH';
  outcome: 'PENDING' | 'CLEARED' | 'NOT_CLEARED';
  platform: string;
  minutes: number;
  mistakes?: string;
  questions: { text: string; answerNotes?: string; wasSolved?: boolean }[];
  lessons: string[];
  weaknesses: { label: string; severity: 'MINOR' | 'MODERATE' | 'CRITICAL' }[];
}[] = [
  {
    type: 'TECHNICAL_INTERVIEW',
    daysAgo: 9,
    confidence: 'MEDIUM',
    outcome: 'PENDING',
    platform: 'Google Meet',
    minutes: 50,
    mistakes: 'Started with the model before saying what the system does.',
    questions: [
      {
        text: 'Explain your project architecture',
        answerNotes: 'Went bottom-up and lost them.',
        wasSolved: false,
      },
      { text: 'Why Isolation Forest for the anomaly detection?', wasSolved: true },
      { text: 'Difference between GRU and LSTM', wasSolved: true },
    ],
    lessons: ['Explain the architecture from high level, to components, to data flow.'],
    weaknesses: [{ label: 'System design explanation', severity: 'CRITICAL' }],
  },
  {
    type: 'ONLINE_ASSESSMENT',
    daysAgo: 5,
    confidence: 'LOW',
    outcome: 'NOT_CLEARED',
    platform: 'HackerRank',
    minutes: 90,
    mistakes: 'Spent forty minutes on the first problem.',
    questions: [
      { text: 'Longest substring without repeating characters', wasSolved: true },
      {
        text: 'Shortest path in a weighted graph',
        answerNotes: 'Ran out of time on the heap.',
        wasSolved: false,
      },
    ],
    lessons: ['Move on after fifteen minutes and come back.'],
    weaknesses: [
      { label: 'Graph traversal under time pressure', severity: 'MODERATE' },
      { label: 'Time management in OA', severity: 'MODERATE' },
    ],
  },
  {
    type: 'HR_INTERVIEW',
    daysAgo: 2,
    confidence: 'HIGH',
    outcome: 'CLEARED',
    platform: 'Zoom',
    minutes: 30,
    questions: [
      { text: 'Tell me about a time you disagreed with a teammate', wasSolved: true },
      { text: 'Why this company?', wasSolved: true },
    ],
    lessons: ['Have two stories ready for conflict and for failure.'],
    weaknesses: [{ label: 'Explanation of system design', severity: 'MINOR' }],
  },
];

export async function seedMemory(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.weakness.deleteMany({ where: { userId, isDemo: true } });
  await prisma.question.deleteMany({ where: { userId, isDemo: true } });
  await prisma.lesson.deleteMany({ where: { userId, isDemo: true } });
  await prisma.assessmentRecord.deleteMany({ where: { userId, isDemo: true } });
  await prisma.calendarEvent.deleteMany({
    where: { userId, isDemo: true, description: 'demo-record-prompt' },
  });

  const applications = await prisma.application.findMany({
    where: { userId, isDemo: true, isArchived: false },
    orderBy: { createdAt: 'asc' },
    take: 4,
    select: {
      id: true,
      opportunity: { select: { company: { select: { name: true } } } },
    },
  });
  if (applications.length === 0) {
    console.log('  demo placement memory: no demo applications to attach rounds to, skipped');
    return;
  }

  const evidenceByKey = new Map<
    string,
    { label: string; severity: string; entries: WeaknessEvidence[] }
  >();
  let made = 0;
  for (const [i, spec] of ROUNDS.entries()) {
    const application = applications[i % applications.length]!;
    const occurredAt = new Date(Date.now() - spec.daysAgo * DAY);
    const title = roundTitle(application.opportunity.company.name, spec.type);
    const round = await prisma.assessmentRecord.create({
      data: {
        userId,
        applicationId: application.id,
        type: spec.type,
        occurredAt,
        durationMinutes: spec.minutes,
        confidence: spec.confidence,
        outcome: spec.outcome,
        platform: spec.platform,
        mistakes: spec.mistakes ?? null,
        isDemo: true,
        questions: {
          create: spec.questions.map((q) => ({
            userId,
            text: q.text,
            answerNotes: q.answerNotes ?? null,
            wasSolved: q.wasSolved ?? null,
            isDemo: true,
          })),
        },
        lessons: { create: spec.lessons.map((text) => ({ userId, text, isDemo: true })) },
      },
    });
    await prisma.applicationEvent.create({
      data: {
        userId,
        applicationId: application.id,
        type: 'ASSESSMENT_RECORDED',
        summary: `Recorded ${title.toLowerCase()}: ${spec.questions.length} questions, ${spec.lessons.length} lesson${spec.lessons.length === 1 ? '' : 's'}`,
        occurredAt,
        metadata: { assessmentId: round.id, outcome: spec.outcome },
      },
    });
    for (const w of spec.weaknesses) {
      // The same words, as the real rules would match them, are one weakness.
      const key = weaknessKey(w.label);
      const entry: WeaknessEvidence = {
        assessmentId: round.id,
        round: title,
        at: occurredAt.toISOString(),
      };
      const seen = evidenceByKey.get(key);
      if (seen) seen.entries.push(entry);
      else evidenceByKey.set(key, { label: w.label, severity: w.severity, entries: [entry] });
    }
    made += 1;
  }

  for (const w of evidenceByKey.values()) {
    const first = w.entries[0]!;
    const last = w.entries[w.entries.length - 1]!;
    await prisma.weakness.create({
      data: {
        userId,
        label: w.label,
        severity: w.severity as 'MINOR' | 'MODERATE' | 'CRITICAL',
        evidence: w.entries as never,
        occurrences: w.entries.length,
        assessmentId: first.assessmentId,
        firstSeenAt: new Date(first.at),
        lastSeenAt: new Date(last.at),
        isDemo: true,
      },
    });
  }

  // An interview that has just happened and has no record, for the "How did it go?" prompt.
  const waiting = applications[3] ?? applications[applications.length - 1]!;
  await prisma.calendarEvent.create({
    data: {
      userId,
      title: 'Technical interview',
      category: 'INTERVIEW',
      startsAt: new Date(Date.now() - 20 * 3_600_000),
      endsAt: new Date(Date.now() - 19 * 3_600_000),
      applicationId: waiting.id,
      description: 'demo-record-prompt',
      isDemo: true,
    },
  });
  console.log(
    `  demo placement memory: ${made} rounds, ${evidenceByKey.size} weaknesses, 1 round to record`,
  );
}
