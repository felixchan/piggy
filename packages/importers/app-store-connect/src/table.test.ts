import { describe, expect, it } from "vitest";
import { columnsOf } from "./facts.ts";
import { fixture } from "./recordings.ts";
import { nameOf, reports } from "./reports.ts";
import { ReportUnreadable, readTable } from "./table.ts";

const [discovery, downloads, sessions] = reports;
if (!discovery || !downloads || !sessions) throw new Error("the reports table changed");

describe("a report's table", () => {
  it("is read by column name, whatever the columns' order", async () => {
    const usual = readTable(
      await fixture("discovery-standard-1029.tsv"),
      columnsOf(discovery),
      nameOf(discovery),
    );
    const reordered = readTable(
      await fixture("discovery-standard-1029-reordered.tsv"),
      columnsOf(discovery),
      nameOf(discovery),
    );
    expect(usual[0]).toEqual({
      Date: "2026-10-27",
      Counts: "55",
      Event: "Impression",
      Territory: "AU",
      "Source Type": "App Store browse",
    });
    expect(reordered).toEqual([
      {
        Date: "2026-10-28",
        Counts: "7",
        Event: "Page view",
        Territory: "BR",
        "Source Type": "Web referrer",
      },
      {
        Date: "2026-10-28",
        Counts: "10",
        Event: "Page view",
        Territory: "US",
        "Source Type": "App Store search",
      },
    ]);
  });

  it("ignores a column Apple's page doesn't name", async () => {
    const text = await fixture("downloads-standard-extra-column.tsv");
    expect(text.split("\n")[0]).toContain("Acquisition Window");
    const rows = readTable(text, columnsOf(downloads), nameOf(downloads));
    expect(rows).toHaveLength(4);
    expect(Object.keys(rows[0] ?? {})).toEqual(columnsOf(downloads));
  });

  it("refuses a report missing a column the importer needs", async () => {
    const text = await fixture("sessions-standard-no-sessions.tsv");
    expect(() => readTable(text, columnsOf(sessions), nameOf(sessions))).toThrow(ReportUnreadable);
    expect(() => readTable(text, columnsOf(sessions), nameOf(sessions))).toThrow(
      'App Sessions Standard has no "Sessions" column',
    );
  });

  it("reads a header alone as no rows", () => {
    expect(readTable("Date\tCounts\n", ["Date", "Counts"], "R")).toEqual([]);
  });
});
