import { Prisma } from '../generated/prisma';
import type { PrismaClient } from '../generated/prisma';

/**
 * Everything ColdPrep holds about one student, for a download (SRS 8.2, NFR-008).
 *
 * It is built from the data model itself, not from a list somebody keeps: every table with a
 * `userId` is included unless it is named in `excluded`, so a table added later is in the
 * download the day it exists, and a test fails if one is left out by accident. Credentials,
 * sessions, two-factor secrets and job bookkeeping are the exceptions, and OAuth tokens are left
 * out of the connection rows, because a download is a thing that gets emailed to oneself.
 */
export interface ExportPolicy {
  excludedModels: readonly string[];
  excludedFields: Readonly<Record<string, readonly string[]>>;
}

type Delegate = {
  findMany(args: {
    where: Record<string, unknown>;
    orderBy: { id: 'asc' };
    take: number;
    skip?: number;
    cursor?: { id: string };
  }): Promise<Record<string, unknown>[]>;
};

const lowerFirst = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
const PAGE = 500;

/** The tables that carry a student's data, by name. */
export function userOwnedModels(): string[] {
  return Prisma.dmmf.datamodel.models
    .filter((m) => m.fields.some((f) => f.name === 'userId' && f.kind === 'scalar'))
    .map((m) => m.name);
}

export interface DataExportResult {
  document: {
    format: 'coldprep-export@1';
    exportedAt: string;
    user: Record<string, unknown>;
    data: Record<string, Record<string, unknown>[]>;
  };
  counts: Record<string, number>;
}

export async function buildDataExport(
  prisma: PrismaClient,
  userId: string,
  policy: ExportPolicy,
  now: Date = new Date(),
): Promise<DataExportResult> {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, email: true, name: true, createdAt: true, image: true },
  });

  const data: Record<string, Record<string, unknown>[]> = {};
  const counts: Record<string, number> = {};
  const client = prisma as unknown as Record<string, Delegate>;

  for (const model of userOwnedModels()) {
    if (policy.excludedModels.includes(model)) continue;
    const omit = new Set(policy.excludedFields[model] ?? []);
    const rows: Record<string, unknown>[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = await client[lowerFirst(model)]!.findMany({
        where: { userId },
        orderBy: { id: 'asc' },
        take: PAGE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      });
      for (const row of page) {
        rows.push(
          omit.size === 0
            ? row
            : Object.fromEntries(Object.entries(row).filter(([key]) => !omit.has(key))),
        );
      }
      if (page.length < PAGE) break;
      cursor = page[page.length - 1]?.id as string;
    }
    if (rows.length > 0) {
      data[model] = rows;
      counts[model] = rows.length;
    }
  }

  return {
    document: { format: 'coldprep-export@1', exportedAt: now.toISOString(), user, data },
    counts,
  };
}
