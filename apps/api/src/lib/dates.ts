/**
 * PostgreSQL `date` columns have no time zone. Prisma represents them as JS Dates at
 * midnight UTC, so converting through UTC (never local time) keeps the calendar day intact.
 */
export function toIsoDate(date: Date): string;
export function toIsoDate(date: Date | null): string | null;
export function toIsoDate(date: Date | null): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function fromIsoDate(value: string): Date;
export function fromIsoDate(value: string | null): Date | null;
export function fromIsoDate(value: string | null): Date | null {
  return value === null ? null : new Date(`${value}T00:00:00.000Z`);
}
