import { Injectable } from '@nestjs/common';
import {
  QUEUE_NAMES,
  SYSTEM_JOB_PREFIX,
  suggestTasks,
  wordingHash,
  type CatalogueEntry,
  type SuggestionInterview,
  type SuggestionResponseRow,
  type TaskSuggestion,
  type WordingItem,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundError } from '../common/errors';
import { TasksService } from '../tasks/tasks.service';
import { JobsService } from '../jobs/jobs.service';
import { PreparationService } from './preparation.service';

/**
 * Suggested tasks for today (FR-064, FR-065): what to study for the interviews coming up and
 * which recorded weaknesses to practise, each with the reason it is suggested.
 *
 * Rules, not a model, choose them (`suggestTasks`), so each can say exactly where it came from.
 * Nothing becomes a task until the student takes it, and an answer is remembered: a suggestion
 * that was taken or declined is not made again, and a weakness that was declined comes back only
 * if it has come up in another round since. The user id always comes from the session (NFR-007).
 */
@Injectable()
export class SuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly preparation: PreparationService,
    private readonly tasks: TasksService,
    private readonly jobs: JobsService,
  ) {}

  private async compute(userId: string, limit: number, now: Date): Promise<TaskSuggestion[]> {
    const [hub, weaknesses, answered, open, catalogue] = await Promise.all([
      this.preparation.overview(userId),
      this.preparation.weaknessesFor(userId),
      this.prisma.suggestionResponse.findMany({ where: { userId } }),
      this.prisma.task.findMany({
        where: { userId, status: { in: ['OPEN', 'IN_PROGRESS'] } },
        select: { title: true },
      }),
      this.prisma.topic.findMany({
        orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
        select: { id: true, name: true, slug: true, category: true },
      }),
    ]);

    const interviews: SuggestionInterview[] = hub.upcoming.map((u) => ({
      eventId: u.id,
      company: u.company?.name ?? null,
      roundLabel: u.roundLabel,
      startsAt: new Date(u.startsAt),
      away: u.away,
      priorities: u.priorities,
    }));
    const responses = new Map<string, SuggestionResponseRow>(
      answered.map((r) => [r.key, { response: r.response, atOccurrences: r.atOccurrences }]),
    );
    return suggestTasks({
      now,
      interviews,
      weaknesses,
      catalogue: catalogue as CatalogueEntry[],
      responses,
      openTaskTitles: new Set(open.map((t) => t.title.toLowerCase())),
      limit,
    });
  }

  /**
   * Up to three things worth doing today. Each has the rules' sentence for why; where a model has
   * reworded it from the same facts, and the wording passed its checks, that is shown instead and
   * marked. Wording is made in the background: the first look shows the rules' sentence, and the
   * next one the model's if it has arrived (`wordingPending`).
   */
  async list(userId: string, now: Date = new Date()) {
    const rules = await this.compute(userId, 3, now);
    const kept = rules.length
      ? await this.prisma.suggestionWording.findMany({
          where: { userId, key: { in: rules.map((s) => s.key) } },
        })
      : [];
    const suggestions = rules.map((s) => {
      const hash = wordingHash(s);
      const worded = kept.find((k) => k.key === s.key && k.factsHash === hash);
      return {
        ...s,
        ruleReason: s.reason,
        reason: worded?.text ?? s.reason,
        wording: worded ? ('AI' as const) : ('RULES' as const),
      };
    });
    const missing = suggestions.filter((s) => s.wording === 'RULES');
    const wordingPending = missing.length > 0 && (await this.askForWording(userId, missing, now));
    return { suggestions, wordingPending };
  }

  /** Queues the rewording once for a set of facts in ten minutes. Returns whether it is on its way. */
  private async askForWording(
    userId: string,
    missing: TaskSuggestion[],
    now: Date,
  ): Promise<boolean> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      select: { aiEnabled: true },
    });
    if (profile?.aiEnabled === false) return false;
    const items: WordingItem[] = missing.map((s) => ({
      key: s.key,
      title: s.title,
      facts: s.facts,
    }));
    const key = `${SYSTEM_JOB_PREFIX}suggestion-wording:${Math.floor(now.getTime() / 600_000)}:${items.map((i) => `${i.key}=${wordingHash(i)}`).join(',')}`;
    const already = await this.prisma.jobRecord.findFirst({
      where: { userId, queue: QUEUE_NAMES.ai, idempotencyKey: key },
      select: { id: true },
    });
    if (already) return true;
    try {
      await this.jobs.enqueue({
        queue: QUEUE_NAMES.ai,
        name: 'suggestion-wording',
        userId,
        data: { kind: 'SUGGESTION_WORDING', items },
        idempotencyKey: key,
        progressMessage: 'Wording your suggestions...',
      });
      return true;
    } catch {
      // The rules' sentences stand on their own; not being able to queue is not an error here.
      return false;
    }
  }

  /** Takes a suggestion: a real task is made, marked as suggested, due today. */
  async accept(userId: string, key: string, now: Date = new Date()) {
    const suggestion = (await this.compute(userId, 50, now)).find((s) => s.key === key);
    if (!suggestion) throw new NotFoundError('That suggestion');

    const dueAt = new Date(now);
    dueAt.setHours(23, 59, 0, 0);
    const task = await this.tasks.create(userId, {
      title: suggestion.title,
      description: suggestion.reason,
      category: 'PREPARATION',
      priority: suggestion.priority,
      estimateMinutes: suggestion.minutes,
      dueAt: dueAt.toISOString(),
      labelIds: [],
      ...(suggestion.topicId ? { topicId: suggestion.topicId } : {}),
    });
    await this.prisma.task.update({
      where: { id: task.id },
      data: { isAiSuggested: true },
    });
    await this.answer(userId, suggestion, 'ACCEPTED');
    return this.tasks.get(userId, task.id);
  }

  /** Declines a suggestion. It is not made again until its weakness comes up once more. */
  async dismiss(userId: string, key: string, now: Date = new Date()) {
    const suggestion = (await this.compute(userId, 50, now)).find((s) => s.key === key);
    if (!suggestion) throw new NotFoundError('That suggestion');
    await this.answer(userId, suggestion, 'DISMISSED');
    return { ok: true };
  }

  private answer(userId: string, s: TaskSuggestion, response: 'ACCEPTED' | 'DISMISSED') {
    return this.prisma.suggestionResponse.upsert({
      where: { userId_key: { userId, key: s.key } },
      create: { userId, key: s.key, response, atOccurrences: s.atOccurrences },
      update: { response, atOccurrences: s.atOccurrences },
    });
  }
}
