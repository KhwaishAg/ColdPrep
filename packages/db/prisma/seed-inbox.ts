import type { PrismaClient } from '../generated/prisma';
import { classifyReply, freshText } from '@coldprep/shared';
import { prepareDueFollowUps } from '../src/follow-ups';

/**
 * Demo replies for the Placement Inbox (step 4.2): three conversations on three demo
 * applications, each in a different state, so the inbox, the thread view and the
 * suggestion panel open on something real. The suggestions come from the real reply rules,
 * and everything is marked `isDemo`, so connecting an inbox and syncing replaces it cleanly.
 */
const CASES = [
  {
    from: 'Dev Rao',
    subject: 'Re: Backend internship',
    body: 'Hi, thanks for reaching out and for sharing your projects. We would like to schedule a call with the team next week to talk about the internship. Are you free on Tuesday or Wednesday?',
    daysAgo: 0,
  },
  {
    from: 'Maya Iyer',
    subject: 'Re: Interested in joining',
    body: 'Thanks for your note, I have passed it along to the hiring team and will let you know if there is anything else we need from you.',
    daysAgo: 2,
  },
  {
    from: 'Karan Shah',
    subject: 'Your application',
    body: 'Unfortunately we are not moving forward with the data role at this time, but we would like to schedule a call to talk about another team that is hiring.',
    daysAgo: 4,
  },
];

export async function seedInbox(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.emailMessage.deleteMany({ where: { userId, isDemo: true } });

  const applications = await prisma.application.findMany({
    where: { userId, isDemo: true, isArchived: false },
    orderBy: { createdAt: 'asc' },
    take: 12,
    select: {
      id: true,
      opportunity: {
        select: {
          id: true,
          title: true,
          company: { select: { id: true, name: true, domain: true } },
        },
      },
    },
  });
  const usable = applications.filter((a) => a.opportunity.company.domain);

  let made = 0;
  for (const [i, c] of CASES.entries()) {
    const application = usable[i];
    if (!application) break;
    const { company, title } = application.opportunity;
    const domain = company.domain as string;
    const thread = `demo-thread-${i + 1}`;
    const sentAt = new Date(Date.now() - (c.daysAgo + 1) * 86_400_000);
    const replyAt = new Date(Date.now() - c.daysAgo * 86_400_000 - 3_600_000);

    const outreach = await prisma.outreach.create({
      data: {
        userId,
        status: 'SENT',
        subject: `${title} at ${company.name}`,
        sentAt,
        providerThreadId: thread,
        companyId: company.id,
        opportunityId: application.opportunity.id,
        applicationId: application.id,
        isDemo: true,
      },
    });
    await prisma.emailMessage.create({
      data: {
        userId,
        outreachId: outreach.id,
        applicationId: application.id,
        companyId: company.id,
        provider: 'GOOGLE',
        providerMessageId: `demo-out-${i + 1}`,
        providerThreadId: thread,
        direction: 'OUTBOUND',
        subject: `${title} at ${company.name}`,
        fromEmail: 'you@example.com',
        toEmails: [`${c.from.split(' ')[0]?.toLowerCase()}@${domain}`],
        ccEmails: [],
        bodyText: `Hello,\n\nI am writing about the ${title} role at ${company.name}. I would welcome a short conversation.\n\nBest regards`,
        bodyPreview: `Hello, I am writing about the ${title} role at ${company.name}.`,
        sentAt,
        isDemo: true,
      },
    });
    const reply = await prisma.emailMessage.create({
      data: {
        userId,
        outreachId: outreach.id,
        applicationId: application.id,
        companyId: company.id,
        provider: 'GOOGLE',
        providerMessageId: `demo-in-${i + 1}`,
        providerThreadId: thread,
        direction: 'INBOUND',
        subject: c.subject,
        fromEmail: `${c.from.split(' ')[0]?.toLowerCase()}@${domain}`,
        fromName: c.from,
        toEmails: ['you@example.com'],
        ccEmails: [],
        bodyText: c.body,
        bodyPreview: freshText(c.body).slice(0, 200),
        sentAt: replyAt,
        receivedAt: replyAt,
        matchedBy: 'THREAD',
        isDemo: true,
      },
    });
    const reading = classifyReply({ subject: c.subject, body: c.body, fromEmail: reply.fromEmail });
    await prisma.replySuggestion.create({
      data: {
        userId,
        emailMessageId: reply.id,
        classification: reading.classification,
        confidence: reading.confidence,
        rationale: reading.rationale,
        evidence: reading.evidence,
        suggestedStage: reading.stage,
        ambiguous: reading.ambiguous,
        status: 'PENDING',
        modelVersion: 'rules@1',
      },
    });
    made += 1;
  }
  console.log(`  demo inbox: ${made} replies with suggestions, waiting for you to decide`);

  // Follow-ups (step 4.3): two emails that have had no answer, one overdue and one coming up,
  // and a cancelled one beside the replies above. The overdue one is written through the real
  // sweep, so its draft is what a student would be given.
  const quiet = usable.slice(CASES.length, CASES.length + 2);
  const demoOutreach: string[] = [];
  for (const [i, application] of quiet.entries()) {
    const { company, title } = application.opportunity;
    const sentAt = new Date(Date.now() - (i === 0 ? 7 : 2) * 86_400_000);
    const outreach = await prisma.outreach.create({
      data: {
        userId,
        status: 'SENT',
        subject: `${title} at ${company.name}`,
        sentAt,
        providerThreadId: `demo-quiet-${i + 1}`,
        companyId: company.id,
        opportunityId: application.opportunity.id,
        applicationId: application.id,
        isDemo: true,
      },
    });
    demoOutreach.push(outreach.id);
    await prisma.followUp.create({
      data: {
        userId,
        outreachId: outreach.id,
        scheduledAt: new Date(Date.now() + (i === 0 ? -2 : 3) * 86_400_000),
        sequenceNumber: 1,
      },
    });
  }
  const first = await prisma.outreach.findFirst({
    where: { userId, isDemo: true, providerThreadId: 'demo-thread-1' },
    select: { id: true },
  });
  if (first) {
    await prisma.followUp.create({
      data: {
        userId,
        outreachId: first.id,
        scheduledAt: new Date(Date.now() - 86_400_000),
        sequenceNumber: 1,
        status: 'CANCELLED',
        cancelledAt: new Date(),
        cancelReason: 'REPLIED',
      },
    });
  }
  await prepareDueFollowUps(prisma, new Date(), 50, { userId });
  await prisma.outreach.updateMany({
    where: { userId, followUpOfId: { in: demoOutreach } },
    data: { isDemo: true },
  });
  console.log(
    '  demo follow-ups: 1 overdue (draft written), 1 coming up, 1 cancelled because they replied',
  );
}
