import type { PrismaClient } from '@coldprep/db';
import { SUGGESTION_WORDING_V1, type LlmPort } from '@coldprep/ai';
import { wordingHash, wordingHolds, type WordingItem } from '@coldprep/shared';
import { callAudited } from './audited-llm';

export interface WordingRunnerDeps {
  db: PrismaClient;
  /** Null when no model is configured: nothing is reworded and the rules' sentences stand. */
  llm: LlmPort | null;
  modelName?: string;
}

export interface WordingResult {
  /** Wordings kept. */
  kept: number;
  /** Sentences the model wrote that added something to the facts, and were dropped. */
  dropped: number;
}

/**
 * Rewords why tasks are suggested (FR-064). The rules decide what to suggest and why; the model
 * only says it in plainer words, and a sentence is kept only if it adds nothing to the facts it
 * was given (`wordingHolds`). Whatever it does not get right is dropped, and the rules' own
 * sentence is shown, so this can fail without anyone noticing, which is the point.
 */
export class SuggestionWordingRunner {
  constructor(private readonly deps: WordingRunnerDeps) {}

  async run(args: {
    userId: string;
    items: readonly WordingItem[];
    queueJobId?: string | null;
  }): Promise<WordingResult> {
    const { db, llm } = this.deps;
    const { userId } = args;
    const result: WordingResult = { kept: 0, dropped: 0 };
    if (!llm?.isConfigured() || args.items.length === 0) return result;
    const profile = await db.studentProfile.findUnique({
      where: { userId },
      select: { aiEnabled: true },
    });
    if (profile?.aiEnabled === false) return result;

    const items = args.items.slice(0, 6);
    const { output, promptVersion } = await callAudited({
      db,
      llm,
      modelName: this.deps.modelName ?? 'unknown',
      userId,
      queueJobId: args.queueJobId,
      kind: 'PREPARATION_SUGGESTION',
      prompt: SUGGESTION_WORDING_V1,
      subject: { type: 'User', id: userId },
      untrusted: [{ label: 'the suggestions and their facts', text: JSON.stringify(items) }],
    });

    for (const item of items) {
      const written = output.items.find((o) => o.key === item.key);
      if (!written || !wordingHolds(written.text, item.facts)) {
        if (written) result.dropped += 1;
        continue;
      }
      const factsHash = wordingHash(item);
      await db.suggestionWording.upsert({
        where: { userId_key_factsHash: { userId, key: item.key, factsHash } },
        create: {
          userId,
          key: item.key,
          factsHash,
          text: written.text,
          modelVersion: this.deps.modelName ?? 'model',
          promptVersion,
        },
        update: { text: written.text, modelVersion: this.deps.modelName ?? 'model', promptVersion },
      });
      result.kept += 1;
    }
    return result;
  }
}
