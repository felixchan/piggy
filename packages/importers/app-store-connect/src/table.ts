/** A report Piggy can't read as Apple documents it: a column it needs is missing, or a cell isn't what its column holds. */
export class ReportUnreadable extends Error {
  override readonly name = "ReportUnreadable";
}

/** One row of a report: the cells of the columns asked for, by name. */
export type Row = Readonly<Record<string, string>>;

/**
 * A report's tab-separated text, read by column name, never by position:
 * Apple's own words are that "report column position might change over
 * time". A column asked for and missing is `ReportUnreadable`; a column
 * not asked for is ignored. Each row keeps only the columns asked for.
 */
export const readTable = (text: string, columns: readonly string[], report: string): Row[] => {
  const [head = "", ...lines] = text.split(/\r?\n/).filter((line) => line.length > 0);
  const positions = new Map(head.split("\t").map((name, position) => [name.trim(), position]));
  const missing = columns.filter((column) => !positions.has(column));
  if (missing.length > 0) {
    const named = missing.map((column) => `"${column}"`).join(", ");
    throw new ReportUnreadable(`${report} has no ${named} column`);
  }
  return lines.map((line) => {
    const cells = line.split("\t");
    return Object.fromEntries(
      columns.map((column) => [column, cells[positions.get(column) ?? -1]?.trim() ?? ""]),
    );
  });
};
