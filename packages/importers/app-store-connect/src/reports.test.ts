import { metrics } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { columnsOf, dimColumnOf, factsOf, latestByDay } from "./facts.ts";
import { findReport, nameOf, ReportMissing, reports } from "./reports.ts";
import { ReportUnreadable } from "./table.ts";

const reportNamed = (name: string) => {
  const found = reports.find((r) => r.names.includes(name));
  if (!found) throw new Error(`no report ${name}`);
  return found;
};

/** A report's one row: the documented columns it needs, these values, and every other cell empty. */
const rowOf = (name: string, cells: Record<string, string>) =>
  Object.fromEntries(columnsOf(reportNamed(name)).map((column) => [column, cells[column] ?? ""]));

const factsOfRow = (name: string, cells: Record<string, string>) => [
  ...(factsOf(reportNamed(name), [rowOf(name, { Date: "2026-10-27", ...cells })])
    .get("2026-10-27")
    ?.values() ?? []),
];

const store = { Territory: "US", "Source Type": "App Store search" };
const storeDims = { country: "us", sourceType: "App Store search" };

/**
 * The mapping table, row by row: each report value Apple documents, the
 * metric it fills, and the dims it carries. Each row's value is written as
 * the glossary writes it, and as a different case: Apple's values are not
 * case-sensitive.
 */
const mapping = [
  {
    report: "App Store Discovery and Engagement Standard",
    cells: { Event: "Impression", Counts: "120", ...store },
    metric: "store.impressions",
    dims: storeDims,
    value: 120,
  },
  {
    report: "App Store Discovery and Engagement Standard",
    cells: { Event: "PAGE VIEW", Counts: "40", ...store },
    metric: "store.page_views",
    dims: storeDims,
    value: 40,
  },
  {
    report: "App Downloads Standard",
    cells: { "Download Type": "First-time Download", Counts: "20", ...store },
    metric: "store.downloads",
    dims: storeDims,
    value: 20,
  },
  {
    report: "App Downloads Standard",
    cells: { "Download Type": "redownload", Counts: "3", ...store },
    metric: "store.redownloads",
    dims: storeDims,
    value: 3,
  },
  {
    report: "App Sessions Standard",
    cells: { Sessions: "60", "Unique Devices": "20", ...store },
    metric: "store.sessions",
    dims: storeDims,
    value: 60,
  },
  {
    report: "App Sessions Standard",
    cells: { Sessions: "60", "Unique Devices": "20", ...store },
    metric: "store.active_devices",
    dims: storeDims,
    value: 20,
  },
  {
    report: "App Store Installation and Deletion Standard",
    cells: { Event: "Delete", Counts: "6", ...store },
    metric: "store.deletions",
    dims: storeDims,
    value: 6,
  },
  {
    report: "App Store Purchases Standard",
    cells: { "Proceeds in USD": "6.99", ...store },
    metric: "store.proceeds",
    dims: storeDims,
    value: 6.99,
  },
  {
    report: "App Store Discovery and Engagement Detailed",
    cells: { Event: "Page view", Counts: "6", Campaign: "spring-launch", Territory: "GB" },
    metric: "store.campaign_page_views",
    dims: { campaign: "spring-launch", country: "gb" },
    value: 6,
  },
  {
    report: "App Downloads Detailed",
    cells: {
      "Download Type": "first-time download",
      Counts: "2",
      Campaign: "spring-launch",
      Territory: "US",
    },
    metric: "store.campaign_downloads",
    dims: { campaign: "spring-launch", country: "us" },
    value: 2,
  },
] as const;

describe("the mapping table", () => {
  it.each(mapping)("$report: $metric from $cells", ({ report, cells, metric, dims, value }) => {
    const facts = factsOfRow(report, cells);
    expect(facts.find((f) => f.metric === metric)).toEqual({
      metric,
      day: "2026-10-27",
      dims,
      value,
    });
  });

  it("covers every rule of every report", () => {
    const tested = new Set(
      mapping.map((row) => `${nameOf(reportNamed(row.report))}|${row.metric}`),
    );
    for (const report of reports) {
      for (const rule of report.rules) {
        expect(tested).toContain(`${nameOf(report)}|${rule.metric}`);
      }
    }
  });

  it("counts no row its rules don't name", () => {
    const counted = [
      ["App Store Discovery and Engagement Standard", { Event: "Tap", Counts: "12", ...store }],
      ["App Downloads Standard", { "Download Type": "Auto-update", Counts: "100", ...store }],
      [
        "App Store Installation and Deletion Standard",
        { Event: "Install", Counts: "18", ...store },
      ],
    ] as const;
    for (const [report, cells] of counted) expect(factsOfRow(report, cells)).toEqual([]);
  });

  it("keeps a territory not in core's storefronts, lowercased, and leaves an empty dim out", () => {
    const [fact] = factsOfRow("App Store Discovery and Engagement Standard", {
      Event: "Impression",
      Counts: "5",
      Territory: "BR",
      "Source Type": "",
    });
    expect(fact?.dims).toEqual({ country: "br" });
  });

  it("counts a campaign metric only on rows that name a campaign", () => {
    for (const campaign of ["", "null", "NULL"]) {
      const facts = factsOfRow("App Downloads Detailed", {
        "Download Type": "First-time Download",
        Counts: "18",
        Campaign: campaign,
        Territory: "US",
      });
      expect(facts).toEqual([]);
    }
  });

  it("adds up the rows that differ only in what Piggy doesn't keep", () => {
    const report = reportNamed("App Store Discovery and Engagement Standard");
    const row = rowOf(nameOf(report), { Date: "2026-10-26", Event: "Impression", ...store });
    const facts = factsOf(report, [
      { ...row, Counts: "120" },
      { ...row, Counts: "30" },
    ]);
    expect([...(facts.get("2026-10-26")?.values() ?? [])].map((f) => f.value)).toEqual([150]);
  });

  it("refuses a date or a count it can't read", () => {
    const report = reportNamed("App Sessions Standard");
    const row = rowOf(nameOf(report), { Date: "2026-10-27", Sessions: "1", "Unique Devices": "1" });
    expect(() => factsOf(report, [{ ...row, Date: "10/27/2026" }])).toThrow(ReportUnreadable);
    expect(() => factsOf(report, [{ ...row, Sessions: "many" }])).toThrow(
      'App Sessions Standard: "many" in Sessions is not a number',
    );
  });

  it("takes each day from the latest instance that holds it, never adding two", () => {
    const report = reportNamed("App Store Purchases Standard");
    const on = (day: string, proceeds: string) =>
      rowOf(nameOf(report), { Date: day, "Proceeds in USD": proceeds, ...store });
    const older = factsOf(report, [on("2026-10-26", "10"), on("2026-10-27", "5")]);
    const newer = factsOf(report, [on("2026-10-27", "7"), on("2026-10-28", "3")]);
    const latest = latestByDay([older, newer]);
    const values = [...latest].map(([day, facts]) => [day, [...facts.values()][0]?.value]);
    expect(values).toEqual([
      ["2026-10-26", 10],
      ["2026-10-27", 7],
      ["2026-10-28", 3],
    ]);
  });
});

describe("the reports", () => {
  it("fill only the store's metrics, in Apple's zone, each dim read from a column", () => {
    for (const report of reports) {
      for (const rule of report.rules) {
        expect(rule.metric).toMatch(/^store\./);
        expect(metrics[rule.metric].zone).toBe(metrics["store.impressions"].zone);
        for (const dim of metrics[rule.metric].dims) expect(dimColumnOf(dim).column).toBeTruthy();
      }
    }
  });

  it("take the totals from the Standard reports and the campaign split from the Detailed", () => {
    const byKind = (kind: string) =>
      reports.filter((r) => nameOf(r).endsWith(kind)).flatMap((r) => r.rules.map((x) => x.metric));
    expect(byKind("Detailed")).toEqual(["store.campaign_page_views", "store.campaign_downloads"]);
    expect(byKind("Standard")).not.toContain("store.campaign_page_views");
    expect(byKind("Standard")).not.toContain("store.campaign_downloads");
  });

  it("each need the columns Apple documents for them", () => {
    expect(columnsOf(reportNamed("App Store Discovery and Engagement Standard"))).toEqual([
      "Date",
      "Counts",
      "Event",
      "Territory",
      "Source Type",
    ]);
    expect(columnsOf(reportNamed("App Downloads Detailed"))).toEqual([
      "Date",
      "Counts",
      "Download Type",
      "Campaign",
      "Territory",
    ]);
  });
});

describe("finding a report among those Apple lists", () => {
  const downloads = reportNamed("App Store Downloads Standard");
  const installs = reportNamed("App Store Installations and Deletions Standard");

  it("matches any of its names, without case", () => {
    const listed = (name: string) => [
      { id: "r-crashes", name: "App Crashes" },
      { id: "r-it", name },
    ];
    for (const name of [
      "App Store Downloads Standard",
      "App Downloads Standard",
      "app store downloads standard",
    ]) {
      expect(findReport(downloads, listed(name))).toBe("r-it");
    }
    for (const name of [
      "App Store Installations and Deletions Standard",
      "App Store Installation and Deletion Standard",
    ]) {
      expect(findReport(installs, listed(name))).toBe("r-it");
    }
  });

  it("names what it looked for and every name Apple listed when none matches", () => {
    const listed = [
      { id: "a", name: "App Crashes" },
      { id: "b", name: "App Store Download Standard" },
    ];
    expect(() => findReport(downloads, listed)).toThrow(ReportMissing);
    expect(() => findReport(downloads, listed)).toThrow(
      'Apple lists no report named "App Store Downloads Standard", "App Downloads Standard". It lists: "App Crashes", "App Store Download Standard"',
    );
  });

  it("gives each report the page's title with its content level, first", () => {
    expect(reports.map(nameOf)).toEqual([
      "App Store Discovery and Engagement Standard",
      "App Store Downloads Standard",
      "App Sessions Standard",
      "App Store Installations and Deletions Standard",
      "App Store Purchases Standard",
      "App Store Discovery and Engagement Detailed",
      "App Store Downloads Detailed",
    ]);
  });
});
