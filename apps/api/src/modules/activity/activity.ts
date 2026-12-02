import type { Prisma } from '@prisma/client';
import type { ActivityEvent, ActivityEventType, ActivityPage } from '@orbit/shared';
import type { Db, Tx } from '../../lib/db';
import { AppError } from '../../lib/errors';

type Primitive = string | number | boolean | null;
export type Changes = Record<string, [Primitive, Primitive]>;

/**
 * Field-by-field difference between two plain snapshots, as { field: [before, after] }.
 * Only fields present in `after` are compared, and only real changes are kept.
 */
export function diffChanges<T extends Record<string, Primitive>>(before: T, after: T): Changes {
  const changes: Changes = {};
  for (const key of Object.keys(after)) {
    if (before[key] !== after[key]) changes[key] = [before[key] ?? null, after[key] ?? null];
  }
  return changes;
}

type RecordInput = {
  organizationId: string;
  projectId: string | null;
  actorId: string | null;
  eventType: ActivityEventType;
  entityType: 'project' | 'task' | 'dependency' | 'proposal';
  entityId: string;
  metadata: Prisma.InputJsonObject;
};

/**
 * Appends one event. Always called with the transaction client (`tx`) of the change it
 * describes, so the change and its history are committed together or not at all: there is
 * never a change without an event, or an event for a change that was rolled back.
 */
export async function recordActivity(tx: Tx, input: RecordInput): Promise<void> {
  await tx.activityEvent.create({ data: input });
}

/*
 * Cursor ("keyset") pagination. The cursor is the (createdAt, id) of the last event on the
 * previous page; the next page is every event strictly older than it. Unlike OFFSET, this stays
 * correct when new events arrive between page loads (nothing is skipped or shown twice) and it
 * uses the (project_id, created_at DESC, id DESC) index instead of scanning skipped rows.
 * The id breaks ties when two events share a timestamp.
 */
function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString('base64url');
}

const invalidCursor = () =>
  new AppError(400, 'VALIDATION_ERROR', 'Invalid cursor', [
    { path: 'cursor', message: 'Invalid cursor' },
  ]);

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === 2) {
      const [iso, id] = parsed as unknown[];
      const createdAt = new Date(String(iso));
      const uuid = /^[0-9a-f-]{36}$/i;
      if (!Number.isNaN(createdAt.getTime()) && typeof id === 'string' && uuid.test(id)) {
        return { createdAt, id };
      }
    }
  } catch {
    // fall through
  }
  throw invalidCursor();
}

export async function listProjectActivity(
  db: Db,
  projectId: string,
  { cursor, limit }: { cursor?: string; limit: number },
): Promise<ActivityPage> {
  const after = cursor ? decodeCursor(cursor) : null;
  const rows = await db.activityEvent.findMany({
    where: {
      projectId,
      ...(after
        ? {
            OR: [
              { createdAt: { lt: after.createdAt } },
              { createdAt: after.createdAt, id: { lt: after.id } },
            ],
          }
        : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1, // one extra row tells us whether another page exists
    include: { actor: { select: { id: true, name: true } } },
  });

  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    events: page.map((e): ActivityEvent => ({
      id: e.id,
      eventType: e.eventType as ActivityEventType,
      entityType: e.entityType,
      entityId: e.entityId,
      actor: e.actor,
      metadata: (e.metadata ?? {}) as Record<string, unknown>,
      createdAt: e.createdAt.toISOString(),
    })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}
