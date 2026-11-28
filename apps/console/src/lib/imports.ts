import type { ImportInfo } from "./api.ts";
import { counted } from "./format.ts";

const days = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** "Oct 22 – 28, 2026": the days an import asked for, both included. */
export const windowLabel = (from: string, until: string): string =>
  days.formatRange(new Date(`${from}T12:00:00Z`), new Date(`${until}T12:00:00Z`));

/** "Oct 22 – 28, 2026 · 1,204 rows". */
export const importDetail = (
  last: Pick<NonNullable<ImportInfo["last"]>, "windowFrom" | "windowUntil" | "rowsWritten">,
): string =>
  `${windowLabel(last.windowFrom, last.windowUntil)} · ${counted(last.rowsWritten, "row", "rows")}`;

/** When a source imports by itself, or why it doesn't yet. */
export const scheduleLine = (row: Pick<ImportInfo, "scheduled" | "schedule">): string =>
  row.schedule?.label ?? (row.scheduled === true ? "" : row.scheduled);
