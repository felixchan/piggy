import { type LedgerRow, type LedgerSource, rowCheck, type SubscriberEvent } from "@piggy/core";
import { attribute, earnings } from "@piggy/earnings";
import { type FactLike, summary } from "@piggy/metrics";
import { describe, expect, it } from "vitest";
import { type SampleLedger, type SampleSource, sampleDeclared, sampleLedger } from "./sample.ts";
import { writeSample } from "./write.ts";

const sample = sampleLedger();
const events = sample.sources.revenuecat.flatMap((row) => (row.kind === "event" ? [row] : []));

describe("the sample ledger", () => {
  it("is the same for a seed, and another for another seed", () => {
    expect(sampleLedger()).toEqual(sample);
    expect(sampleLedger({ seed: 2 })).not.toEqual(sample);
  });

  it("covers 120 days, with every row one its source's importer could write", () => {
    expect(sample.window).toEqual({ from: "2026-07-02", until: "2026-10-29" });
    for (const [source, rows] of Object.entries(sample.sources)) {
      const check = rowCheck(sampleDeclared[source as keyof typeof sample.sources]);
      for (const row of rows) expect(() => check(row)).not.toThrow();
    }
    const days = new Set(
      sample.sources["app-store-connect"].map((row) => (row.kind === "fact" ? row.day : "")),
    );
    expect(days.size).toBe(120);
  });

  it("holds a few hundred anonymous subscribers, with every kind of turn, none after its end", () => {
    const subscribers = new Set(events.map((e) => e.subscriber));
    expect(subscribers.size).toBeGreaterThan(150);
    expect(subscribers.size).toBeLessThan(600);
    for (const id of subscribers) expect(id).toMatch(/^anon-1-[a-z0-9-]+$/);
    const types = new Set(events.map((e) => e.type));
    for (const type of ["trial_started", "trial_converted", "renewed", "cancelled", "refunded"]) {
      expect(types, type).toContain(type);
    }
    expect(events.every((e) => e.occurredAt < new Date("2026-10-30T00:00:00Z"))).toBe(true);
    expect(events.filter((e) => e.environment === "sandbox")).toHaveLength(3);
  });

  it("writes the store's campaign split only for the campaigns asked for, changing nothing else", () => {
    const store = sample.sources["app-store-connect"];
    expect(
      store.some((row) => row.kind === "fact" && row.metric.startsWith("store.campaign_")),
    ).toBe(false);

    const campaigns = ["city-sydney", "video-uv-myth-1", "site"];
    const tagged = sampleLedger({ campaigns });
    const isCampaign = (row: LedgerRow) =>
      row.kind === "fact" && row.metric.startsWith("store.campaign_");
    const rows = tagged.sources["app-store-connect"];
    expect(rows.filter((row) => !isCampaign(row))).toEqual(store);
    expect(tagged.sources.revenuecat).toEqual(sample.sources.revenuecat);

    const check = rowCheck(sampleDeclared["app-store-connect"]);
    const sum = (metric: string, campaign?: string) =>
      rows.reduce(
        (total, row) =>
          row.kind === "fact" &&
          row.metric === metric &&
          (campaign === undefined || row.dims?.campaign === campaign)
            ? total + row.value
            : total,
        0,
      );
    for (const campaign of campaigns) {
      const own = rows.filter((row) => row.kind === "fact" && row.dims?.campaign === campaign);
      for (const row of own) expect(() => check(row)).not.toThrow();
      // Both metrics, every day, every country.
      expect(own).toHaveLength(120 * 5 * 2);
      const views = sum("store.campaign_page_views", campaign);
      expect(views).toBeGreaterThan(0);
      expect(views).toBeLessThan(sum("store.page_views") * 0.1);
      expect(sum("store.campaign_downloads", campaign)).toBeLessThan(views);
    }
  });

  it("moves a store rate from a lift's day on, and nothing before it", () => {
    const lifted = sampleLedger({ lifts: [{ from: "2026-09-01", step: "downloads", by: 1.25 }] });
    const earlyFacts = (ledger: SampleLedger) =>
      ledger.sources["app-store-connect"].filter((r) => r.kind === "fact" && r.day < "2026-09-01");
    expect(earlyFacts(lifted)).toEqual(earlyFacts(sample));
    const rate = (ledger: SampleLedger, from: string, until: string) => {
      const sum = (metric: string) =>
        ledger.sources["app-store-connect"].reduce(
          (total, r) =>
            r.kind === "fact" && r.metric === metric && from <= r.day && r.day <= until
              ? total + r.value
              : total,
          0,
        );
      return sum("store.downloads") / sum("store.page_views");
    };
    // A quarter more of the page views download from the lift's day than in the month before.
    const moved =
      rate(lifted, "2026-09-01", "2026-09-30") / rate(lifted, "2026-08-01", "2026-08-31");
    expect(moved).toBeGreaterThan(1.2);
    expect(moved).toBeLessThan(1.3);
  });

  it("holds the creators' subscribers only when asked, changing none of the others", () => {
    expect(events.some((e) => e.offer || e.campaign)).toBe(false);
    const withCreators = sampleLedger({ creators: true });
    const theirs = (row: LedgerRow) => row.kind === "event" && row.subscriber.includes("-c-");
    const others = withCreators.sources.revenuecat.filter((r) => r.kind === "event" && !theirs(r));
    expect(others).toEqual(events);
    expect(withCreators.sources["app-store-connect"]).toEqual(sample.sources["app-store-connect"]);
    const check = rowCheck(sampleDeclared.revenuecat);
    for (const row of withCreators.sources.revenuecat) expect(() => check(row)).not.toThrow();
  });

  it("gives Maya's and Luna's subscribers their word on every event, Maya's the program's offer on the free start, every payment with its proceeds", () => {
    const rows = sampleLedger({ creators: true }).sources.revenuecat.flatMap((r) =>
      r.kind === "event" && r.subscriber.includes("-c-")
        ? [rowCheck(sampleDeclared.revenuecat)(r)]
        : [],
    );
    const read = rows.flatMap((r) => (r.kind === "event" ? [{ ...r, source: "revenuecat" }] : []));
    const maya = read.filter((e) => e.subscriber.includes("-maya-"));
    const luna = read.filter((e) => e.subscriber.includes("-luna-"));
    // Apple marks only the free start with the program's offer; the app sets each word on every event.
    expect(maya.filter((e) => e.offer === "partners").map((e) => e.type)).toEqual([
      "trial_started",
      "trial_started",
      "trial_started",
    ]);
    expect(maya.every((e) => e.campaign === "maya" && e.store === "app_store")).toBe(true);
    expect(luna.every((e) => e.campaign === "luna" && e.store === "play_store")).toBe(true);
    // An offer code's first payment is a plain renewal; Google's trial converts.
    expect(maya.some((e) => e.type === "trial_converted")).toBe(false);
    expect(luna.filter((e) => e.type === "trial_converted")).toHaveLength(1);
    const paid = read.filter((e) => ["trial_converted", "renewed"].includes(e.type));
    // 7.99 × (1 − 0.15) = 6.7915 → 6.79.
    expect(new Set(paid.map((e) => e.proceeds))).toEqual(new Set([6.79]));
    expect(read.filter((e) => e.type === "refunded").map((e) => e.proceeds)).toEqual([-6.79]);

    const attribution = attribute(read, {
      campaign: new Map([
        ["maya", "maya"],
        ["luna", "luna"],
      ]),
    });
    expect(attribution.size).toBe(5);
    const made = earnings(read, attribution, () => ({ shareBps: 5000, windowMonths: 12 }), {
      holdDays: 45,
    });
    // Maya's first subscriber paid fourteen months: the last two fall past a twelve-month window.
    const first = made.lines.filter((l) => l.subscriber.endsWith("maya-1"));
    expect(paid.filter((e) => e.subscriber.endsWith("maya-1"))).toHaveLength(14);
    expect(first).toHaveLength(12);
    expect(made.unpriced).toBe(0);
    // 679 × 50% = 339.5 → 340 (even); the refund −340.
    expect(new Set(made.lines.map((l) => l.amountCents))).toEqual(new Set([340, -340]));
  });

  it("is never written into a database not named piggy_test…", async () => {
    await expect(
      writeSample("postgresql://postgres:postgres@127.0.0.1:55322/postgres"),
    ).rejects.toThrow('refusing to write the sample ledger into "postgres": not a test database');
    await expect(writeSample("postgresql://127.0.0.1:55322/piggy")).rejects.toThrow(
      /not a test database/,
    );
  });
});

/** The sample as the api's summary would read it, every source imported. */
const summaryOf = (ledger: SampleLedger) => {
  const facts: FactLike[] = [];
  const read: SubscriberEvent[] = [];
  for (const [source, rows] of Object.entries(ledger.sources)) {
    const check = rowCheck(sampleDeclared[source as SampleSource]);
    for (const row of rows.map(check)) {
      if (row.kind === "fact") facts.push(row);
      else read.push({ ...row, source });
    }
  }
  const sources: LedgerSource[] = Object.values(sampleDeclared).map((declared) => ({
    ...declared,
    title: declared.source,
    dailyEvents: declared.dailyEvents ?? declared.events,
    imported: true,
  }));
  return summary({
    facts,
    events: read,
    sources,
    window: { from: "2026-10-02", until: "2026-10-29" },
    asOf: new Date("2026-10-30T00:00:00Z"),
    cohorts: { grain: "week", from: "trial_started" },
  });
};

describe("the sample's two paths", () => {
  const withWebhook = summaryOf(sample);
  const daily = sampleLedger({ webhook: false });
  const withoutWebhook = summaryOf(daily);

  it("keeps, without the webhook, only what the daily import sees, and the same charts", () => {
    const types = new Set(
      daily.sources.revenuecat.flatMap((row) => (row.kind === "event" ? [row.type] : [])),
    );
    expect([...types].sort()).toEqual(["purchased", "renewed"]);
    const creators = sampleLedger({ creators: true, webhook: false }).sources.revenuecat;
    expect(creators.some((r) => r.kind === "event" && (r.offer || r.campaign))).toBe(false);
    const facts = (ledger: SampleLedger) =>
      ledger.sources.revenuecat.filter((r) => r.kind === "fact");
    expect(facts(daily)).toEqual(facts(sample));
  });

  it("reads the events with the webhook, and RevenueCat's charts without it", () => {
    const subscriberSteps = (made: typeof withWebhook) =>
      made.funnel.slice(3).map((step) => [step.key, step.basis]);
    expect(subscriberSteps(withWebhook)).toEqual([
      ["trials", "events"],
      ["paid", "events"],
    ]);
    expect(subscriberSteps(withoutWebhook)).toEqual([
      ["trials", "charts"],
      ["paid", "charts"],
    ]);
    expect(withWebhook.subscriptions.churn.basis).toBe("events");
    expect(withoutWebhook.subscriptions.churn.basis).toBe("charts");
    expect(withoutWebhook.subscriptions.activeTrials.basis).toBe("charts");
    expect(withWebhook.subscriptions.active.basis).toBe("events");
    expect(withoutWebhook.subscriptions.active.basis).toBe("charts");
    expect(withWebhook.cohorts.held).toBe(true);
    expect(withoutWebhook.cohorts).toMatchObject({
      held: false,
      waitsFor: [{ source: "revenuecat" }],
    });
  });

  it("counts the same trials either way, since the charts are counted from the events", () => {
    const trials = (made: typeof withWebhook) => made.funnel[3]?.count;
    expect(trials(withoutWebhook)).toBe(trials(withWebhook));
    expect(trials(withoutWebhook)).toBeGreaterThan(0);
    expect(withoutWebhook.subscriptions.activeTrials.value).toBe(
      withWebhook.subscriptions.activeTrials.value,
    );
    // RevenueCat's own count sees the refunds the daily import can't: the same as the events'.
    expect(withoutWebhook.subscriptions.active.value).toBe(withWebhook.subscriptions.active.value);
    expect(withWebhook.subscriptions.active.value).toBeGreaterThan(0);
    // Churn from the chart's counts is a fraction of its own, never 0 for want of events.
    const churn = withoutWebhook.subscriptions.churn.value;
    expect(churn?.denominator).toBeGreaterThan(0);
    expect(churn?.numerator).toBeGreaterThan(0);
  });
});
