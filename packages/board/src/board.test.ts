import type { ProjectContext, StorefrontCode } from "@piggy/core";
import { perMinuteOf } from "@piggy/fetch";
import type { SearchApp, SearchOutput } from "@piggy/tool-appstore-search";
import { describe, expect, it } from "vitest";
import { boardRows, candidates } from "./board.ts";
import { type Found, type Latest, readAsks, readLatest } from "./latest.ts";
import { estimate, planRefresh } from "./refresh.ts";
import { type Ask, sourceIds, sources } from "./sources.ts";

const DAY = 86_400_000;
const now = Date.parse("2026-10-30T12:00:00.000Z");
const daysAgo = (days: number) => new Date(now - days * DAY).toISOString();

const asked = (term: string, country: StorefrontCode, suggested: string[]) => ({
  term,
  country,
  fetchedAt: daysAgo(0),
  queries: [{ query: term, suggestions: suggested.map((s, i) => ({ position: i + 1, term: s })) }],
});

const app = (rank: number, appId: number, ratingCount: number): SearchApp => ({
  rank,
  appId,
  bundleId: `app.${appId}`,
  name: `App ${appId}`,
  seller: "A maker",
  genre: "Weather",
  price: 0,
  currency: "USD",
  rating: 4.5,
  ratingCount,
  releaseDate: daysAgo(400),
  updatedAt: daysAgo(10),
  url: `https://apps.apple.com/app/id${appId}`,
  iconUrl: `https://example.test/${appId}.png`,
});

const searched = (term: string, country: StorefrontCode, apps: SearchApp[]): SearchOutput => ({
  term,
  country,
  fetchedAt: daysAgo(0),
  resultCount: apps.length,
  apps,
});

const context: ProjectContext = {
  countries: ["us", "au"],
  appStoreId: "9",
  competitors: [{ appStoreId: "2", name: "App 2" }],
  terms: ["uv index", "Sunscreen"],
};

const latest: Latest = {
  store: [
    // The newest of two runs in one cell wins, whichever comes first.
    {
      id: "store-new",
      at: daysAgo(0.1),
      output: asked("uv index", "us", ["uv index widget", "uv index", "uv index now"]),
    },
    { id: "store-old", at: daysAgo(3), output: asked("uv index", "us", ["uv index"]) },
    // Stale: older than a week. The term is not among its own suggestions.
    { id: "store-stale", at: daysAgo(9), output: asked("sunscreen", "us", ["sunscreen timer"]) },
    // Not one of the project's cells: never read.
    { id: "store-elsewhere", at: daysAgo(0), output: asked("uv", "us", ["uv light"]) },
  ],
  search: [
    {
      id: "search-uv",
      at: daysAgo(0.5),
      output: searched("UV Index", "us", [
        app(1, 1, 5000),
        app(2, 2, 1200),
        app(3, 3, 10),
        app(4, 9, 3),
      ]),
    },
    {
      id: "search-sunscreen",
      at: daysAgo(2),
      output: searched("sunscreen", "us", [app(1, 1, 5000), app(2, 4, 1)]),
    },
  ],
  web: [
    {
      id: "web-uv",
      at: daysAgo(0.2),
      output: {
        ...asked("uv index", "us", ["uv index today", "uv index", "uv index now"]),
        language: "en",
      },
    },
  ],
};

describe("boardRows", () => {
  const rows = boardRows(context, latest, now);
  const row = (term: string, country: string) => {
    const found = rows.find((r) => r.term === term && r.country === country);
    if (!found) throw new Error(`no row for ${term} in ${country}`);
    return found;
  };

  it("is one row per term in each country, term by term", () => {
    expect(rows.map((r) => [r.term, r.country])).toEqual([
      ["uv index", "us"],
      ["uv index", "au"],
      ["Sunscreen", "us"],
      ["Sunscreen", "au"],
    ]);
  });

  it("reads each present cell from its newest run, linked to it", () => {
    const uv = row("uv index", "us");
    expect(uv.store).toEqual({
      kind: "run",
      run: { id: "store-new", at: daysAgo(0.1) },
      stale: false,
      value: 2,
    });
    expect(uv.web).toMatchObject({ kind: "run", run: { id: "web-uv" }, value: 2 });
    // Of the top 4, two have 1,000 ratings or more; the median of 5000, 1200, 10, 3 is 605.
    expect(uv.crowding).toMatchObject({
      kind: "run",
      run: { id: "search-uv" },
      value: { top: 4, established: 2, medianRatingCount: 605 },
    });
  });

  it("names the top three with the competitors marked, and the project's own rank", () => {
    expect(row("uv index", "us").ranks).toMatchObject({
      kind: "run",
      value: {
        top: [
          { rank: 1, appId: 1, competitor: false },
          { rank: 2, appId: 2, competitor: true },
          { rank: 3, appId: 3, competitor: false },
        ],
        own: { rank: 4, of: 4 },
      },
    });
  });

  it("says when the project's app is not in the top N, and nothing without an App Store id", () => {
    expect(row("Sunscreen", "us").ranks).toMatchObject({ value: { own: { rank: null, of: 2 } } });
    const { appStoreId: _, ...noApp } = context;
    const [first] = boardRows(noApp, latest, now);
    expect(first?.ranks).toMatchObject({ value: { own: null } });
  });

  it("marks a run older than a week as stale, and a cell with no run as not run", () => {
    const sunscreen = row("Sunscreen", "us");
    expect(sunscreen.store).toMatchObject({
      kind: "run",
      run: { id: "store-stale" },
      stale: true,
      value: null,
    });
    expect(sunscreen.web).toEqual({ kind: "not run" });
    expect(sunscreen.both).toEqual({ kind: "not run" });
    const au = row("uv index", "au");
    for (const column of ["store", "crowding", "ranks", "web", "both"] as const) {
      expect(au[column]).toEqual({ kind: "not run" });
    }
  });

  it("says whether both sources share the term, linked to the web's run, as old as the older", () => {
    expect(row("uv index", "us").both).toEqual({
      kind: "run",
      run: { id: "web-uv", at: daysAgo(0.2) },
      stale: false,
      value: { term: true, count: 2 },
    });
  });
});

describe("candidates", () => {
  it("ranks what the latest suggestion runs surfaced, the ones both sources suggest first", () => {
    expect(candidates(context, latest)).toEqual([
      { rank: 1, term: "uv index now", suggestedBy: 2, both: true },
      { rank: 2, term: "uv index widget", suggestedBy: 1, both: false },
      { rank: 3, term: "sunscreen timer", suggestedBy: 1, both: false },
      { rank: 4, term: "uv index today", suggestedBy: 1, both: false },
    ]);
  });

  it("leaves out the project's own terms, whatever their case", () => {
    const withNow = { ...context, terms: [...context.terms, "UV Index Now"] };
    expect(candidates(withNow, latest).map((c) => c.term)).not.toContain("uv index now");
  });
});

describe("planRefresh and estimate", () => {
  it("asks only the missing and day-old cells, and none already being asked", () => {
    const asking: Ask[] = [{ source: "web", term: "sunscreen", country: "us" }];
    const plan = planRefresh(context, latest, asking, now);
    expect(plan.map((a) => [a.source, a.term, a.country])).toEqual([
      ["store", "uv index", "au"],
      ["search", "uv index", "au"],
      ["web", "uv index", "au"],
      ["store", "Sunscreen", "us"],
      ["search", "Sunscreen", "us"],
      ["store", "Sunscreen", "au"],
      ["search", "Sunscreen", "au"],
      ["web", "Sunscreen", "au"],
    ]);
    expect(estimate(plan)).toEqual({ runs: 8, minutes: 1 });
  });

  it("takes as long as its busiest source, at its pace", () => {
    const many = Array.from(
      { length: 41 },
      (_, i): Ask => ({
        source: "store",
        term: `t${i}`,
        country: "us",
      }),
    );
    expect(estimate(many)).toEqual({ runs: 41, minutes: 3 });
    expect(estimate([])).toEqual({ runs: 0, minutes: 0 });
  });

  it("reads each source's pace from the gentle fetch's rate table, by its host", () => {
    for (const source of sourceIds) {
      expect(perMinuteOf(sources[source].host), source).toBe(20);
    }
  });
});

describe("readLatest and readAsks", () => {
  const found = (toolId: string, id: string, output: unknown): Found => ({
    toolId,
    term: "uv index",
    country: "us",
    id,
    at: daysAgo(0),
    output,
  });

  it("reads each run by its own tool's schema, and leaves out the rest", () => {
    const read = readLatest([
      found("appstore-suggestions", "a", asked("uv index", "us", ["uv index"])),
      found("appstore-app", "b", {}),
      // A web run whose output does not read (it has no language) is left out.
      found("web-suggestions", "c", asked("uv index", "us", [])),
    ]);
    expect(read.store.map((r) => r.id)).toEqual(["a"]);
    expect(read.search).toEqual([]);
    expect(read.web).toEqual([]);
  });

  it("reads the cells being asked from the runs' tools", () => {
    expect(
      readAsks([
        found("appstore-suggestions", "a", null),
        found("appstore-app", "b", null),
        found("web-suggestions", "c", null),
      ]),
    ).toEqual([
      { source: "store", term: "uv index", country: "us" },
      { source: "web", term: "uv index", country: "us" },
    ]);
  });
});
