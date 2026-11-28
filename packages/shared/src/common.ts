import { z } from 'zod';

/**
 * Calendar date with no time of day, as `YYYY-MM-DD`. Start and due dates are dates, not
 * instants: "due 1 Dec" means the same day for everyone, whatever their time zone.
 * Rejects impossible dates such as 2026-02-30.
 */
export const isoDateSchema = z.iso.date('Use a valid date (YYYY-MM-DD)');

/** Optional free text: trims it, treats "" as "no value" (null), and caps its length. */
export const optionalTextSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters`)
    .transform((s) => (s === '' ? null : s))
    .nullable();

/** Every update carries the version the client last saw (optimistic concurrency). */
export const versionSchema = z.number().int().min(1);

/**
 * `YYYY-MM-DD` strings sort the same way as the dates they represent, so they can be
 * compared as plain strings.
 */
export function isDateOrderValid(start?: string | null, end?: string | null): boolean {
  return !start || !end || end >= start;
}

export const userRefSchema = z.object({ id: z.uuid(), name: z.string() });
export type UserRef = z.infer<typeof userRefSchema>;
