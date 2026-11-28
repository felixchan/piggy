import {
  addDays,
  addMonths,
  type Day,
  type Importer,
  type LedgerRow,
  type MetricKey,
  metricKeys,
  type NewProject,
  type SubscriberEventType,
  subscriberEventTypes,
} from "@piggy/core";
import { minus, times, toCents, toDollars } from "@piggy/earnings";
import { revenueOf, subscriptions } from "@piggy/metrics";

/** A made-up project: the owner's database never holds its numbers. */
export const sampleProject: NewProject = {
  slug: "tidewise",
  name: "Tidewise",
  hue: "sky",
  context: { countries: ["us", "au", "gb", "ca", "nz"], competitors: [], terms: ["tide times"] },
};

/** mulberry32: a small seeded generator, so a seed always makes the same ledger. */
const generator = (seed: number) => {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    next,
    chance: (p: number) => next() < p,
    /** A value within ±spread of its mean. */
    around: (mean: number, spread = 0.15) => mean * (1 + (next() * 2 - 1) * spread),
    pick: <T>(table: readonly { share: number; value: T }[]): T => {
      let roll = next();
      for (const row of table) {
        roll -= row.share;
        if (roll < 0) return row.value;
      }
      return (table.at(-1) as { value: T }).value;
    },
  };
};
type Random = ReturnType<typeof generator>;

const countries = [
  { value: "us", share: 0.55 },
  { value: "au", share: 0.2 },
  { value: "gb", share: 0.12 },
  { value: "ca", share: 0.08 },
  { value: "nz", share: 0.05 },
] as const;

/** Where impressions come from, and how often each turns into a page view. */
const sourceTypes = [
  { value: "App Store search", share: 0.6, viewRate: 0.09 },
  { value: "App Store browse", share: 0.25, viewRate: 0.05 },
  { value: "Web referrer", share: 0.1, viewRate: 0.4 },
  { value: "App referrer", share: 0.05, viewRate: 0.3 },
] as const;

interface Plan {
  product: string;
  price: number;
  months: number;
  /** The chance a paid period is the last. */
  churn: number;
}

const plans: readonly { value: Plan; share: number }[] = [
  { value: { product: "tidewise.monthly", price: 7.99, months: 1, churn: 0.12 }, share: 0.7 },
  { value: { product: "tidewise.annual", price: 39.99, months: 12, churn: 0.3 }, share: 0.3 },
];

const TRIAL_DAYS = 7;
const DAY_MS = 86_400_000;

export type SampleSource = "app-store-connect" | "revenuecat";

/** What the sample writes for each source, declared as its importer would. */
export const sampleDeclared: Record<
  SampleSource,
  Pick<Importer, "source" | "title" | "metrics" | "events" | "dailyEvents" | "currencies">
> = {
  "app-store-connect": {
    source: "app-store-connect",
    title: "App Store Connect",
    currencies: ["USD"],
    metrics: metricKeys.filter((key) => key.startsWith("store.")),
    events: [],
  },
  revenuecat: {
    source: "revenuecat",
    title: "RevenueCat",
    currencies: ["USD"],
    metrics: metricKeys.filter((key) => key.startsWith("subs.")),
    events: subscriberEventTypes,
    // As RevenueCat's backfill: only the payments.
    dailyEvents: ["purchased", "renewed"],
  },
};

export interface SampleOptions {
  seed?: number;
  days?: number;
  /** The last day it covers. */
  end?: Day;
  /**
   * Campaign tokens (a link's `ct`) whose page views and first-time
   * downloads the store reports too, each day by country. None by default.
   */
  campaigns?: readonly string[];
  /**
   * Whether RevenueCat's webhook delivered: by default it did, so every
   * event is there. Without it, only what the daily import sees, a trial's
   * conversion read as a purchase; the charts' facts are the same.
   */
  webhook?: boolean;
  /**
   * Made-up changes that moved the store's rates: from each lift's day on,
   * the rate into its step is multiplied by `by`. None by default; a lift
   * changes the store from its day, and the subscribers its downloads bring.
   */
  lifts?: readonly SampleLift[];
  /**
   * Whether the creators' subscribers are there too (`sampleCreators`):
   * Maya's on iOS, by her offer, and Luna's on Android, by her word, each
   * paid event with its proceeds. None by default.
   */
  creators?: boolean;
}

/** The store's rate into a step (page views from impressions, or downloads from page views), moved from a day. */
export interface SampleLift {
  from: Day;
  step: "page_views" | "downloads";
  by: number;
}

export interface SampleLedger {
  window: { from: Day; until: Day };
  /** What each source yields, as its importer would. */
  sources: Record<SampleSource, LedgerRow[]>;
}

type EventRow = Extract<LedgerRow, { kind: "event" }>;

/** The store's half: each day's impressions down to downloads, by country and source type. */
const storeFacts = (
  random: Random,
  day: Day,
  index: number,
  days: number,
  lift: (step: SampleLift["step"]) => number,
): LedgerRow[] => {
  const growth = 0.5 + index / days;
  const weekend = [0, 6].includes(new Date(`${day}T12:00:00Z`).getUTCDay()) ? 1.15 : 1;
  const rows: LedgerRow[] = [];
  const fact = (metric: MetricKey, dims: Record<string, string>, value: number) =>
    rows.push({ kind: "fact", metric, day, dims, value: Math.max(0, Math.round(value)) });
  for (const country of countries) {
    for (const source of sourceTypes) {
      const dims = { country: country.value, sourceType: source.value };
      const impressions = random.around(900 * growth * weekend * country.share * source.share);
      const views = random.around(impressions * source.viewRate * lift("page_views"));
      const downloads = random.around(views * 0.32 * lift("downloads"));
      fact("store.impressions", dims, impressions);
      fact("store.page_views", dims, views);
      fact("store.downloads", dims, downloads);
      fact("store.redownloads", dims, random.around(downloads * 0.08, 0.5));
      fact("store.deletions", dims, random.around(downloads * 0.2, 0.4));
      fact("store.sessions", dims, random.around(downloads * 9 * growth));
      fact("store.active_devices", dims, random.around(downloads * 4 * growth));
    }
  }
  return rows;
};

/**
 * The store's campaign split of a day, from Apple's Detailed reports: each
 * campaign takes a small share of each country's page views, fixed for the
 * campaign, and a third of those download. Well below the totals, as Apple's
 * are.
 */
const campaignFacts = (
  random: Random,
  day: Day,
  store: readonly LedgerRow[],
  shares: ReadonlyMap<string, number>,
): LedgerRow[] =>
  countries.flatMap(({ value: country }) => {
    const views = store.reduce(
      (total, f) =>
        f.kind === "fact" && f.metric === "store.page_views" && f.dims?.country === country
          ? total + f.value
          : total,
      0,
    );
    return [...shares].flatMap(([campaign, share]): LedgerRow[] => {
      const dims = { campaign, country };
      const pageViews = Math.max(0, Math.round(random.around(views * share, 0.4)));
      const downloads = Math.max(0, Math.round(random.around(pageViews * 0.33, 0.4)));
      return [
        { kind: "fact", metric: "store.campaign_page_views", day, dims, value: pageViews },
        { kind: "fact", metric: "store.campaign_downloads", day, dims, value: downloads },
      ];
    });
  });

/** One subscriber's life, from a trial or a purchase, to the end of the sample or theirs. */
const lifeOf = (
  random: Random,
  subscriber: string,
  start: Date,
  plan: Plan,
  country: string,
  trial: boolean,
): Omit<EventRow, "eventId">[] => {
  const base = {
    kind: "event" as const,
    subscriber,
    product: plan.product,
    country,
    store: "app_store",
    environment: "production" as const,
  };
  const event = (
    type: SubscriberEventType,
    at: Date,
    extra: Partial<Pick<EventRow, "price" | "expiresAt" | "period">> = {},
  ) => ({ ...base, type, occurredAt: at, period: "normal" as const, ...extra });
  const events: Omit<EventRow, "eventId">[] = [];

  let paidFrom = start;
  if (trial) {
    const trialEnds = new Date(start.getTime() + TRIAL_DAYS * DAY_MS);
    events.push(event("trial_started", start, { period: "trial", expiresAt: trialEnds, price: 0 }));
    if (!random.chance(0.42)) {
      if (random.chance(0.7)) {
        const at = new Date(start.getTime() + random.next() * TRIAL_DAYS * DAY_MS);
        events.push(event("trial_cancelled", at, { period: "trial" }));
      }
      events.push(event("expired", trialEnds, { period: "trial" }));
      return events;
    }
    paidFrom = trialEnds;
  }

  for (let paid = 0; ; paid += 1) {
    const until = addMonths(paidFrom, plan.months);
    const type = paid > 0 ? "renewed" : trial ? "trial_converted" : "purchased";
    events.push(event(type, paidFrom, { price: plan.price, expiresAt: until }));
    if (random.chance(0.03)) {
      const at = new Date(paidFrom.getTime() + 3 * DAY_MS);
      events.push(event("refunded", at, { price: -plan.price }));
      return events;
    }
    if (random.chance(plan.churn)) {
      const at = new Date(until.getTime() - random.next() * 20 * DAY_MS);
      events.push(event("cancelled", at < paidFrom ? paidFrom : at));
      events.push(event("expired", until));
      return events;
    }
    paidFrom = until;
  }
};

/** The subscriptions' facts of a day, by country, as RevenueCat's charts would give them. */
const subscriptionFacts = (events: readonly EventRow[], day: Day): LedgerRow[] => {
  const end = new Date(`${addDays(day, 1)}T00:00:00Z`);
  const start = new Date(`${day}T00:00:00Z`);
  return countries.flatMap(({ value: country }) => {
    const own = events
      .filter((e) => e.country === country)
      .map((e) => ({ ...e, price: e.price ?? null, expiresAt: e.expiresAt ?? null }));
    const now = subscriptions(own, end);
    const dims = { country };
    const ofDay = own.filter((e) => e.occurredAt >= start && e.occurredAt < end);
    const count = (counted: (e: (typeof ofDay)[number]) => boolean) => ofDay.filter(counted).length;
    const fact = (metric: MetricKey, value: number): LedgerRow => ({
      kind: "fact",
      metric,
      day,
      dims,
      value,
    });
    return [
      fact("subs.active", now.active),
      fact("subs.active_trials", now.activeTrials),
      fact("subs.mrr", Number(now.mrr.toFixed(2))),
      fact("subs.revenue", Number(revenueOf(ofDay).toFixed(2))),
      // The charts the daily import can't see the events of, counted from them.
      fact(
        "subs.trials_new",
        count((e) => e.type === "trial_started"),
      ),
      fact(
        "subs.paid_new",
        count((e) => e.type === "trial_converted" || e.type === "purchased"),
      ),
      fact("subs.churn_actives", subscriptions(own, start).active),
      fact("subs.churn_expired", count(endsPaid)),
      fact(
        "subs.transactions",
        count((e) => (e.price ?? 0) > 0),
      ),
      fact(
        "subs.refunds",
        count((e) => e.type === "refunded"),
      ),
    ];
  });
};

/** The store's commission the sample's proceeds are paid after: a small business's, with no tax. */
const COMMISSION = 0.15;

/** What the store pays the app for a price: the price less the commission, to the cent. */
const proceedsOf = (price: number) => toDollars(toCents(times(price, minus(1, COMMISSION))));

/** One creator subscriber's life, written by hand: what happened, in months from the sample's end. */
interface CreatorLife {
  subscriber: string;
  /**
   * The creator's word the app records (`$campaign`) on every event, and on
   * iOS the program's Apple offer, which marks the free start only.
   */
  via: { campaign: string; offer?: string };
  store: "app_store" | "play_store";
  country: string;
  /** The free start, in calendar months before the sample's end. */
  startsMonthsAgo: number;
  /** How the free start's first payment arrives: a plain renewal (an Apple offer code), or a conversion. */
  paidAs: "renewed" | "trial_converted";
  /** Monthly payments after the free month; 0 lets the trial lapse. */
  payments: number;
  /** A refund of the last payment, three days after it. */
  refunded?: true;
}

/**
 * **The creators' subscribers**, on the monthly
 * plan after a free month. Every one carries their creator's word on every
 * event, as the app sets `$campaign` before buying: `maya` on iOS, `luna`
 * on Android. Maya's redeemed her code inside the program's Apple offer
 * `partners`: the free start pays nothing and names the offer, and the
 * payments after it are plain renewals with no offer, as RevenueCat sends
 * them. One of Maya's has renewed for fourteen
 * months, past a twelve-month window; one of each is refunded or lapses.
 */
export const sampleCreators: readonly CreatorLife[] = [
  {
    subscriber: "maya-1",
    via: { campaign: "maya", offer: "partners" },
    store: "app_store",
    country: "us",
    startsMonthsAgo: 15,
    paidAs: "renewed",
    payments: 14,
  },
  {
    subscriber: "maya-2",
    via: { campaign: "maya", offer: "partners" },
    store: "app_store",
    country: "au",
    startsMonthsAgo: 3,
    paidAs: "renewed",
    payments: 2,
  },
  {
    subscriber: "maya-3",
    via: { campaign: "maya", offer: "partners" },
    store: "app_store",
    country: "us",
    startsMonthsAgo: 2,
    paidAs: "renewed",
    payments: 1,
    refunded: true,
  },
  {
    subscriber: "luna-1",
    via: { campaign: "luna" },
    store: "play_store",
    country: "us",
    startsMonthsAgo: 4,
    paidAs: "trial_converted",
    payments: 3,
  },
  {
    subscriber: "luna-2",
    via: { campaign: "luna" },
    store: "play_store",
    country: "gb",
    startsMonthsAgo: 2,
    paidAs: "trial_converted",
    payments: 0,
  },
];

const MONTHLY = plans[0]?.value as Plan;

/** One creator subscriber's events, from their free start to the sample's end. */
const creatorLife = (seed: number, life: CreatorLife, endsAt: Date): EventRow[] => {
  const subscriber = `anon-${seed}-c-${life.subscriber}`;
  const word = life.via.campaign;
  const event = (
    n: number,
    type: SubscriberEventType,
    occurredAt: Date,
    more: Partial<EventRow> = {},
  ): EventRow => ({
    kind: "event",
    eventId: `txn:${seed}-c-${life.subscriber}-${n}`,
    subscriber,
    type,
    product: MONTHLY.product,
    period: "normal",
    price: null,
    proceeds: null,
    country: life.country,
    store: life.store,
    environment: "production",
    occurredAt,
    expiresAt: null,
    offer: null,
    campaign: word,
    ...more,
  });
  const start = addMonths(endsAt, -life.startsMonthsAgo);
  const paidFrom = addMonths(start, 1);
  const events: EventRow[] = [
    event(0, "trial_started", start, {
      period: life.paidAs === "trial_converted" ? "trial" : "normal",
      price: 0,
      proceeds: 0,
      expiresAt: paidFrom,
      offer: life.via.offer ?? null,
    }),
  ];
  for (let n = 1; n <= life.payments; n += 1) {
    const at = addMonths(start, n);
    events.push(
      event(n, n === 1 ? life.paidAs : "renewed", at, {
        price: MONTHLY.price,
        proceeds: proceedsOf(MONTHLY.price),
        expiresAt: addMonths(at, 1),
      }),
    );
  }
  const last = events.at(-1) as EventRow;
  if (life.refunded) {
    events.push(
      event(life.payments + 1, "refunded", new Date(last.occurredAt.getTime() + 3 * DAY_MS), {
        eventId: `evt:${seed}-c-${life.subscriber}-refund`,
        price: -MONTHLY.price,
        proceeds: -proceedsOf(MONTHLY.price),
      }),
    );
  } else if (life.payments === 0) {
    events.push(
      event(1, "expired", paidFrom, {
        eventId: `evt:${seed}-c-${life.subscriber}-expired`,
        period: "trial",
      }),
    );
  }
  return events.filter((e) => e.occurredAt < endsAt);
};

/** A paid period's end: it expired, or was refunded. A trial's expiry is not churn. */
const endsPaid = (event: Pick<EventRow, "type" | "period">) =>
  event.type === "refunded" || (event.type === "expired" && event.period !== "trial");

/**
 * The events as the daily import alone would see them: its event types
 * only, a trial's conversion as the purchase it looks like, and no offer
 * or creator's word, which only the webhook carries.
 */
const seenDaily = (events: readonly EventRow[]): EventRow[] => {
  const daily = new Set(sampleDeclared.revenuecat.dailyEvents);
  return events
    .map((e) => (e.type === "trial_converted" ? { ...e, type: "purchased" as const } : e))
    .map((e) => ({ ...e, offer: null, campaign: null }))
    .filter((e) => daily.has(e.type));
};

/**
 * A plausible 120 days of a made-up app: the store's facts by country and
 * source type (and by campaign, for the campaigns asked for), and a few
 * hundred anonymous subscribers' events with trials, conversions,
 * renewals, cancellations and refunds. The same seed always makes the
 * same ledger.
 */
export const sampleLedger = ({
  seed = 1,
  days = 120,
  end = "2026-10-29",
  campaigns = [],
  webhook = true,
  lifts = [],
  creators = false,
}: SampleOptions = {}): SampleLedger => {
  const random = generator(seed);
  // A stream of its own, so the campaigns change nothing else the seed makes.
  const campaignRandom = generator(seed ^ 0x5bd1e995);
  const shares = new Map(campaigns.map((c) => [c, 0.01 + campaignRandom.next() * 0.05]));
  const from = addDays(end, -(days - 1));
  const endsAt = new Date(`${addDays(end, 1)}T00:00:00Z`);
  const store: LedgerRow[] = [];
  const lives: Omit<EventRow, "eventId">[] = [];
  let subscribers = 0;

  for (let index = 0; index < days; index += 1) {
    const day = addDays(from, index);
    const lift = (step: SampleLift["step"]) =>
      lifts.reduce((by, l) => (l.step === step && l.from <= day ? by * l.by : by), 1);
    const facts = storeFacts(random, day, index, days, lift);
    store.push(...facts, ...campaignFacts(campaignRandom, day, facts, shares));
    const downloads = facts
      .filter((f) => f.kind === "fact" && f.metric === "store.downloads")
      .reduce((total, f) => total + (f.kind === "fact" ? f.value : 0), 0);
    const starters = Math.round(random.around(downloads * 0.07, 0.3));
    for (let n = 0; n < starters; n += 1) {
      subscribers += 1;
      const at = new Date(Date.parse(`${day}T00:00:00Z`) + random.next() * DAY_MS);
      const subscriber = `anon-${seed}-${subscribers.toString(36).padStart(4, "0")}`;
      lives.push(
        ...lifeOf(
          random,
          subscriber,
          at,
          random.pick(plans),
          random.pick(countries),
          random.chance(0.9),
        ),
      );
    }
  }

  const events: EventRow[] = lives
    .filter((e) => e.occurredAt < endsAt)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime())
    .map((e, n) => ({ ...e, eventId: `evt:${seed}-${n + 1}` }))
    .concat(creators ? sampleCreators.flatMap((life) => creatorLife(seed, life, endsAt)) : [])
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  // A tester's purchases in the sandbox: kept, never counted.
  const sandbox: EventRow[] = [1, 2, 3].map((n) => ({
    kind: "event",
    eventId: `evt:${seed}-sandbox-${n}`,
    subscriber: `anon-${seed}-sandbox`,
    type: "purchased",
    product: "tidewise.monthly",
    period: "normal",
    price: 7.99,
    country: "us",
    store: "app_store",
    environment: "sandbox",
    occurredAt: new Date(Date.parse(`${addDays(end, -n * 10)}T15:00:00Z`)),
    expiresAt: addMonths(new Date(Date.parse(`${addDays(end, -n * 10)}T15:00:00Z`)), 1),
  }));

  const subsFacts = Array.from({ length: days }, (_, index) =>
    subscriptionFacts(events, addDays(from, index)),
  ).flat();

  return {
    window: { from, until: end },
    sources: {
      "app-store-connect": store,
      revenuecat: [...subsFacts, ...(webhook ? events : seenDaily(events)), ...sandbox],
    },
  };
};
