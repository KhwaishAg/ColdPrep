import { Injectable } from '@nestjs/common';
import {
  suggestTasks,
  type CatalogueEntry,
  type SuggestionInterview,
  type SuggestionResponseRow,
  type TaskSuggestion,
} from '@coldprep/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotFoundError } from '../common/errors';
import { TasksService } from '../tasks/tasks.service';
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

  /** Up to three things worth doing today. */
  async list(userId: string, now: Date = new Date()) {
    return { suggestions: await this.compute(userId, 3, now) };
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
