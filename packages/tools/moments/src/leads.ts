import type { LibraryKind, Span } from "./schema.ts";

/**
 * How many days before a moment its post should be ready, by how long the
 * moment runs and where it comes from: a holiday a week, an awareness day
 * two, a week or a month thirty, the sky a week. A project's own date
 * carries its own lead.
 */
export const leadDays: Record<Span, Record<LibraryKind, number>> = {
  day: { holiday: 7, awareness: 14, sky: 7 },
  week: { holiday: 30, awareness: 30, sky: 30 },
  month: { holiday: 30, awareness: 30, sky: 30 },
};
