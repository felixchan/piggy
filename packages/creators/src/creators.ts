import { Day, formatCents, minorDigits, Storefront, type StorefrontCode } from "@piggy/core";
import { z } from "zod";
import { filled, type PayoutDeclaration } from "./provider.ts";

/**
 * The creator program: a project's creators, the stages they move through,
 * the deals the program's menu allows, and the posts they make. What may
 * happen is data, here; the database and the door enforce it.
 */

// ── Stages ───────────────────────────────────────────────────────────────

/**
 * **A creator's stages, each a row:** its title, the stages it may move to,
 * and whether it is still open. `declined` and `opted_out` are reachable
 * from every open stage. `not_a_fit` is a candidate looked at and passed
 * over, its reason in a note, so it is never researched twice. A move not in the table is refused. A move into a
 * closed stage ends the creator's running deal.
 */
const stageRows = {
  candidate: { title: "Candidate", next: ["contacted", "not_a_fit"], open: true },
  contacted: { title: "Contacted", next: ["replied"], open: true },
  replied: { title: "Replied", next: ["agreed"], open: true },
  agreed: { title: "Agreed", next: ["active"], open: true },
  active: { title: "Active", next: ["paused", "ended"], open: true },
  paused: { title: "Paused", next: ["active", "ended"], open: true },
  ended: { title: "Ended", next: [], open: false },
  declined: { title: "Declined", next: [], open: false },
  opted_out: { title: "Opted out", next: [], open: false },
  not_a_fit: { title: "Not a fit", next: [], open: false },
} as const satisfies Record<string, { title: string; next: readonly string[]; open: boolean }>;

export type CreatorStage = keyof typeof stageRows;
export const creatorStageKeys = Object.keys(stageRows) as [CreatorStage, ...CreatorStage[]];
export const CreatorStage = z.enum(creatorStageKeys);

/** Reachable from every open stage. */
const fromAnyOpen = ["declined", "opted_out"] as const satisfies readonly CreatorStage[];

export interface StageRow {
  title: string;
  next: readonly CreatorStage[];
  open: boolean;
}

export const creatorStages = Object.fromEntries(
  creatorStageKeys.map((key): [CreatorStage, StageRow] => {
    const row: { title: string; next: readonly CreatorStage[]; open: boolean } = stageRows[key];
    return [key, { ...row, next: row.open ? [...row.next, ...fromAnyOpen] : row.next }];
  }),
) as unknown as Record<CreatorStage, StageRow>;

/** Whether the table allows a creator in `from` to move to `to`. */
export const canMove = (from: CreatorStage, to: CreatorStage): boolean =>
  creatorStages[from].next.includes(to);

/** The stage only a deal's approval moves a creator into. */
export const DEAL_STAGE = "active" as const satisfies CreatorStage;
/** The stage a creator must be in for a deal to be proposed. */
export const DEALING_STAGE = "agreed" as const satisfies CreatorStage;

/** Why a move is refused, in one line; null when the table allows it. */
export const moveRefusal = (from: CreatorStage, to: CreatorStage): string | null =>
  canMove(from, to)
    ? null
    : `a creator in ${creatorStages[from].title} can't move to ${creatorStages[to].title}; from ${creatorStages[from].title}: ${
        creatorStages[from].next.map((stage) => creatorStages[stage].title).join(", ") || "nowhere"
      }`;

// ── The word ─────────────────────────────────────────────────────────────

/** The longest word, in letters and digits. */
export const WORD_LENGTH = 20;

/**
 * **A creator's code word:** upper-case letters and digits, at most 20.
 * People type it (MAYA); it is the creator's custom code inside the
 * program's one Apple offer on iOS, and their word on Android; on both, the
 * app records it as RevenueCat's `$campaign`. Like a username: the creator chooses it on the portal after signing, first come
 * first served, unique within a project, and never reused: Apple never
 * lets a word be used twice.
 */
export const Word = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]+$/, "upper-case letters and digits only")
  .max(WORD_LENGTH, `at most ${WORD_LENGTH} letters and digits`);
export type Word = z.infer<typeof Word>;

/**
 * The words that could be made from a name, best first: its letters and
 * digits, upper-cased, then the same with 2, 3, … at the end, each held to
 * the length. A name with no letter or digit gives `CREATOR`'s.
 */
export function* wordsFrom(name: string): Generator<Word> {
  const base =
    name
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase() || "CREATOR";
  yield base.slice(0, WORD_LENGTH);
  for (let n = 2; ; n += 1) {
    const suffix = String(n);
    yield `${base.slice(0, WORD_LENGTH - suffix.length)}${suffix}`;
  }
}

// ── Channels ─────────────────────────────────────────────────────────────

export const creatorPlatforms = {
  tiktok: { title: "TikTok" },
  instagram: { title: "Instagram" },
  youtube: { title: "YouTube" },
  x: { title: "X" },
  other: { title: "Other" },
} as const satisfies Record<string, { title: string }>;
export type CreatorPlatform = keyof typeof creatorPlatforms;
export const creatorPlatformKeys = Object.keys(creatorPlatforms) as [
  CreatorPlatform,
  ...CreatorPlatform[],
];
export const CreatorPlatform = z.enum(creatorPlatformKeys);

/** A handle as people write it, without its `@`. */
export const Handle = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .transform((handle) => handle.replace(/^@/, ""));

/** One measurement of a channel: its followers, its engagement as a fraction, its audience's countries. */
export const ChannelMeasurement = z.object({
  followers: z.number().int().min(0).max(10_000_000_000),
  engagement: z.number().min(0).max(1).nullable().default(null),
  audienceCountries: z.array(z.string().trim().toLowerCase().length(2)).max(20).default([]),
});
export type ChannelMeasurement = z.infer<typeof ChannelMeasurement>;

/** A channel as it is added: where, the handle, the address, and a first measurement if there is one. */
export const NewChannel = z.object({
  platform: CreatorPlatform,
  handle: Handle,
  url: z.url().max(500),
  measured: ChannelMeasurement.optional(),
});
export type NewChannel = z.infer<typeof NewChannel>;

/** A creator's own fields, never money's: what `creators.update` may change. */
export const CreatorFields = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.email().max(200).nullable().default(null),
  /** The creator's own country, lower-case ISO 3166 alpha-2. */
  country: z.string().trim().toLowerCase().length(2),
  /** The page where the business email was published. */
  emailSourceUrl: z.url().max(500).nullable().default(null),
});
export type CreatorFields = z.infer<typeof CreatorFields>;

/** `creators.add`: a candidate, with their channels. */
export const NewCreator = CreatorFields.extend({
  channels: z.array(NewChannel).min(1, "give at least one channel").max(10),
});
export type NewCreator = z.infer<typeof NewCreator>;

export const CreatorUpdate = CreatorFields.partial();
export type CreatorUpdate = z.infer<typeof CreatorUpdate>;

export const CreatorNote = z.object({ body: z.string().trim().min(1).max(4000) });

// ── The program ──────────────────────────────────────────────────────────

/**
 * The free periods the program's offer may give: Apple's durations of at most
 * 90 days, the ceiling on both stores, which the
 * offer-code limits hold too.
 */
export const freePeriods = {
  THREE_DAYS: { title: "3 days", days: 3 },
  ONE_WEEK: { title: "1 week", days: 7 },
  TWO_WEEKS: { title: "2 weeks", days: 14 },
  ONE_MONTH: { title: "1 month", days: 30 },
  TWO_MONTHS: { title: "2 months", days: 60 },
  THREE_MONTHS: { title: "3 months", days: 90 },
} as const satisfies Record<string, { title: string; days: number }>;
export type FreePeriod = keyof typeof freePeriods;
export const freePeriodKeys = Object.keys(freePeriods) as [FreePeriod, ...FreePeriod[]];
export const FreePeriod = z.enum(freePeriodKeys);

const Cents = z.number().int().min(0).max(100_000_000);

/** The days of the week, Monday first, as a sending window names them. */
export const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof weekdays)[number];
export const Weekday = z.enum(weekdays);

/**
 * **When a message may go, in the recipient's own time:** the days, and
 * the hours from `from` until `until` (9 until 17 is 9:00 to 17:00).
 */
export const SendingWindow = z
  .object({
    days: z.array(Weekday).min(1).max(7),
    from: z.number().int().min(0).max(23),
    until: z.number().int().min(1).max(24),
  })
  .refine((window) => window.from < window.until, {
    message: "the window opens before it closes",
    path: ["until"],
  });
export type SendingWindow = z.infer<typeof SendingWindow>;

/**
 * **A mailbox's ramp:** from each day since its first send, the most it
 * sends a day, until the next step. The first step is day 0, and the steps
 * go up in days.
 */
export const OutreachRamp = z
  .array(
    z.object({
      fromDay: z.number().int().min(0).max(365),
      cap: z.number().int().min(1).max(500),
    }),
  )
  .min(1)
  .max(20)
  .refine((steps) => steps[0]?.fromDay === 0, "the first step is day 0")
  .refine(
    (steps) => steps.every((step, i) => i === 0 || step.fromDay > (steps[i - 1]?.fromDay ?? 0)),
    "the steps go up in days",
  );
export type OutreachRamp = z.infer<typeof OutreachRamp>;

/** A host a message may link to: `example.com`; its subdomains count too. */
const LinkHost = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, "a host, such as example.com");
/**
 * A host the portal answers on, as a browser sends it: `go.example.com`,
 * or with a port on the Mac (`127.0.0.1:4541`).
 */
export const PortalHost = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?::\d{1,5})?$/,
    "a host, such as go.example.com",
  );

/** An Android app's package name, as Google Play names it: `com.example.app`. */
export const AndroidPackage = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/,
    "a package, such as com.example.app",
  );

/** An agreement's version: the name of its file under `portal/<slug>/agreements/` (`v0`). */
export const AgreementVersion = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9.-]{0,19}$/, "a short name, such as v0");
const ShareBps = z.number().int().min(1).max(10_000);
const WindowMonths = z.number().int().min(1).max(120);

/**
 * **The program's settings, each a row:** its schema, its default and its line on the settings page. Every
 * number the owner may change is here, never in code. `territories`' default is
 * the project's own countries, filled in when the row is made.
 */
export const programSettings = {
  enabled: {
    title: "On",
    line: "Off, no job touches Apple and no rule makes tasks. Deals can still be approved; their codes wait.",
    schema: z.boolean(),
    default: false,
  },
  shareBps: {
    title: "Share",
    line: "The creator's share of each payment's proceeds, in basis points: 5,000 is half.",
    schema: ShareBps,
    default: 5_000,
  },
  windowMonths: {
    title: "Window",
    line: "How many months from a subscriber's first payment after they were brought earn.",
    schema: WindowMonths,
    default: 12,
  },
  freePeriod: {
    title: "Free period",
    line: "How long the program's offer is free: one of Apple's durations, at most 90 days. The offer keeps the period it was made with.",
    schema: FreePeriod,
    default: "ONE_MONTH",
  },
  appleSubscriptionId: {
    title: "Plan the offer opens",
    line: "The App Store subscription the program's offer sits on, and with it every creator's code: a code belongs to one plan.",
    schema: z.string().trim().min(1).max(40).nullable(),
    default: null,
  },
  androidOfferTag: {
    title: "Google Play offer tag",
    line: "The tag of the Google Play offer the app buys through for a creator's subscriber.",
    schema: z.string().trim().min(1).max(60).nullable(),
    default: null,
  },
  feeMenuCents: {
    title: "Fee menu",
    line: "The guaranteed fees, in cents, an agent may propose; a deal has one of them or none.",
    schema: z.array(Cents.min(1)).max(10),
    default: [5_000, 10_000, 20_000],
  },
  holdDays: {
    title: "Hold",
    line: "Days after a line before it may be paid: Apple's payment lag and most refunds.",
    schema: z.number().int().min(0).max(365),
    default: 45,
  },
  minimumCents: {
    title: "Minimum",
    line: "The least a payout is, in cents; under it, the balance carries.",
    schema: Cents,
    default: 2_500,
  },
  payday: {
    title: "Payday",
    line: "The day of the month the batch is made.",
    schema: z.number().int().min(1).max(28),
    default: 15,
  },
  refundGraceDays: {
    title: "Refund grace",
    line: "Days past the window's end a refund still takes its line back.",
    schema: z.number().int().min(0).max(365),
    default: 60,
  },
  territories: {
    title: "Territories",
    line: "The countries the program's offer is made in, and the creators written to live in.",
    schema: z.array(Storefront).min(1).max(175),
    default: [] as StorefrontCode[],
  },
  payoutProvider: {
    title: "Payout provider",
    line: "Who pays the creators: the kind of the connection their payouts go through.",
    schema: z.string().trim().min(1).max(40),
    default: "mercury",
  },
  taxThresholdCents: {
    title: "Year-end threshold",
    line: "What a creator is paid in a calendar year before the provider files its year-end form for them. None, the provider's own.",
    schema: Cents.nullable(),
    default: null,
  },
  checkLagDays: {
    title: "Stores' lag",
    line: "How many days after a payment the stores pay it into the provider's account: the ledger's window ends this long before the deposits'.",
    schema: z.number().int().min(0).max(180),
    default: 35,
  },
  checkThresholdBps: {
    title: "Check's threshold",
    line: "How far the ledger may drift from the stores' deposits, in basis points, before approving the batch needs a note.",
    schema: z.number().int().min(0).max(10_000),
    default: 1_000,
  },
  outreachDailyCap: {
    title: "Day cap",
    line: "The most messages a mailbox sends in a day, however far its ramp has come.",
    schema: z.number().int().min(1).max(500),
    default: 30,
  },
  outreachRamp: {
    title: "Ramp",
    line: "A new mailbox's warm-up: from each day since its first send, the most it sends a day.",
    schema: OutreachRamp,
    default: [
      { fromDay: 0, cap: 5 },
      { fromDay: 7, cap: 10 },
      { fromDay: 14, cap: 15 },
      { fromDay: 21, cap: 20 },
      { fromDay: 28, cap: 30 },
    ] as OutreachRamp,
  },
  outreachWindow: {
    title: "Sending window",
    line: "When a message may go, in the recipient's own time; one written outside it waits.",
    schema: SendingWindow,
    default: { days: ["mon", "tue", "wed", "thu", "fri"], from: 9, until: 17 } as SendingWindow,
  },
  followUpDays: {
    title: "Follow-up wait",
    line: "Days a thread waits after Piggy's last message before each follow-up: the first, then the second.",
    schema: z.array(z.number().int().min(1).max(60)).min(1).max(5),
    default: [4, 7],
  },
  maxFollowUps: {
    title: "Follow-ups",
    line: "The most follow-ups a thread gets without a reply; then it stops.",
    schema: z.number().int().min(0).max(5),
    default: 2,
  },
  pitchReviews: {
    title: "Pitches to review",
    line: "While above zero, an agent's pitch waits on Waiting on you before it goes, and each one you approve counts it down; follow-ups and replies never wait.",
    schema: z.number().int().min(0).max(1_000),
    default: 20,
  },
  goHost: {
    title: "Code pages' host",
    line: "Where each creator's code page is, on the app's own domain (go.example.com/maya); the portal answers there. None, no code page.",
    schema: PortalHost.nullable(),
    default: null,
  },
  creatorsHost: {
    title: "Creators' host",
    line: "Where creators sign in, sign their agreement and see their money (creators.example.com). None, no invitation can be made.",
    schema: PortalHost.nullable(),
    default: null,
  },
  androidPackage: {
    title: "Android package",
    line: "The app's package on Google Play: an Android phone on a code page is sent there, with the creator in the install referrer.",
    schema: AndroidPackage.nullable(),
    default: null,
  },
  agreementVersion: {
    title: "Agreement",
    line: "The version of the creator agreement a deal is signed under: a file in portal/<project>/agreements/. A draft can't be signed on the box.",
    schema: AgreementVersion.nullable(),
    default: null,
  },
  outreachLinkHosts: {
    title: "Links allowed",
    line: "The sites a message may link to besides its unsubscribe and the program's own two hosts, such as the app's own; a subdomain counts.",
    schema: z.array(LinkHost).max(10),
    default: [] as string[],
  },
} as const;

export type ProgramSettingKey = keyof typeof programSettings;
export const programSettingKeys = Object.keys(programSettings) as [
  ProgramSettingKey,
  ...ProgramSettingKey[],
];

type SchemaOf<K extends ProgramSettingKey> = (typeof programSettings)[K]["schema"];

/** Every setting, checked. */
export const ProgramSettings = z.object(
  Object.fromEntries(programSettingKeys.map((key) => [key, programSettings[key].schema])) as {
    [K in ProgramSettingKey]: SchemaOf<K>;
  },
);
export type ProgramSettings = z.infer<typeof ProgramSettings>;

/** `PATCH …/creators/program`: any of the settings. */
export const ProgramUpdate = ProgramSettings.partial();
export type ProgramUpdate = z.infer<typeof ProgramUpdate>;

/**
 * **The hosts a message may link to:** the program's own list, and its two
 * portal hosts (each without its port), so an invitation or a code page
 * always passes the outbox's link check.
 */
export const linkHostsOf = (
  program: Pick<ProgramSettings, "outreachLinkHosts" | "goHost" | "creatorsHost">,
): string[] => [
  ...new Set([
    ...program.outreachLinkHosts,
    ...[program.goHost, program.creatorsHost].flatMap((host) =>
      host === null ? [] : [host.replace(/:\d+$/, "")],
    ),
  ]),
];

/**
 * Why a project's currency can't run a creator program, or null when it
 * can: its amounts are kept in hundredths, so the currency must have two
 * minor digits.
 */
export const programCurrencyRefusal = (currency: string): string | null =>
  minorDigits(currency) === 2
    ? null
    : `The creator program keeps its money in hundredths, and ${currency} has ${minorDigits(currency)} digits after the point: a project in ${currency} can't run one.`;

/** The settings a program is made with: the defaults, its territories the project's countries. */
export const defaultProgram = (countries: readonly StorefrontCode[]): ProgramSettings =>
  ProgramSettings.parse({
    ...Object.fromEntries(programSettingKeys.map((key) => [key, programSettings[key].default])),
    territories: countries.length > 0 ? countries : ["us"],
  });

// ── Deals ────────────────────────────────────────────────────────────────

/** A deal's numbers. */
export const DealTerms = z.object({
  shareBps: ShareBps,
  windowMonths: WindowMonths,
  freePeriod: FreePeriod,
  /** A guaranteed fee, or none. */
  feeCents: Cents.nullable(),
});
export type DealTerms = z.infer<typeof DealTerms>;

/** A `deal` proposal's payload: the creator and the numbers. The creator chooses their word. */
export const DealPayload = DealTerms.extend({
  creatorId: z.uuid(),
  /** For the summary and the view; the creator is read by id. */
  creatorName: z.string().min(1),
});
export type DealPayload = z.infer<typeof DealPayload>;

/** What the owner may change on approving a deal: its numbers. */
export const DealChanges = DealTerms.partial();
export type DealChanges = z.infer<typeof DealChanges>;

export const dealStatuses = ["approved", "active", "ended"] as const;
export type DealStatus = (typeof dealStatuses)[number];

/** A deal's money, as words, in the program's currency: "50% for 12 months, free 1 month, fee $100.00". */
export const dealLine = (terms: DealTerms, currency: string): string =>
  [
    `${terms.shareBps / 100}% for ${terms.windowMonths} months`,
    `free ${freePeriods[terms.freePeriod].title}`,
    terms.feeCents === null ? "no fee" : `fee ${formatCents(terms.feeCents, currency)}`,
  ].join(", ");

/** The program's menu, in a sentence: what an agent may propose. */
export const menuLine = (program: ProgramSettings): string =>
  `the menu: share ${program.shareBps} bps, window ${program.windowMonths} months, free period ${program.freePeriod}, fee none or one of ${
    program.feeMenuCents.join(", ") || "(no fees)"
  } cents`;

/**
 * **What an agent may propose, held to the program's menu:** the program's
 * own share, window and free period, and no fee or one of the menu's. The
 * refusal names what is off and gives the menu; null when it is on it.
 */
export const menuRefusal = (program: ProgramSettings, terms: DealTerms): string | null => {
  const off = [
    terms.shareBps !== program.shareBps && `share ${terms.shareBps} bps`,
    terms.windowMonths !== program.windowMonths && `window ${terms.windowMonths} months`,
    terms.freePeriod !== program.freePeriod && `free period ${terms.freePeriod}`,
    terms.feeCents !== null &&
      !program.feeMenuCents.includes(terms.feeCents) &&
      `fee ${terms.feeCents} cents`,
  ].filter((item): item is string => typeof item === "string");
  return off.length === 0
    ? null
    : `not on the program's menu: ${off.join(", ")}; ${menuLine(program)}`;
};

// ── The program's offer and the creators' codes ─────────────────────────

/**
 * **What Piggy asks of Apple:** one offer per project, its
 * free period the program's, and each creator's custom code inside it.
 * Apple names only the offer on a transaction, so the creator is known
 * from the word the app records (`$campaign`).
 */
export const programOfferRules = {
  /** The offer's reference name: what RevenueCat reports as `offer_code` for every creator's subscriber. */
  referenceName: "partners",
  customerEligibilities: ["NEW"],
  offerEligibility: "REPLACE_INTRO_OFFERS",
  /** How many may redeem one creator's code: Apple's own ceiling, so no cap below it. */
  codeRedemptions: 25_000,
} as const;

/** The program's offer's life: made once, never switched off by Piggy. */
export const programOfferStatuses = ["making", "active", "failed"] as const;
export type ProgramOfferStatus = (typeof programOfferStatuses)[number];

/** A creator's code's life, with their deal: it ends only when the deal does. */
export const codeStatuses = [
  "waiting",
  "making",
  "active",
  "deactivating",
  "ended",
  "failed",
] as const;
export type CodeStatus = (typeof codeStatuses)[number];

/** A wait: why, in words, and whether it holds for what is read. */
interface Wait<C> {
  why: (context: C) => string;
  waits: (context: C) => boolean;
}

/** The first wait that holds, in words; null when none does. */
const firstWait = <C>(rows: readonly Wait<C>[], context: C): string | null => {
  const row = rows.find((wait) => wait.waits(context));
  return row ? row.why(context) : null;
};

/** What the program's offer is read against before Apple is asked for it. */
export interface OfferReadiness {
  enabled: boolean;
  appleSubscriptionId: string | null;
  /** Whether the project's App Store Connect connection is checked `ok`. */
  appleConnected: boolean;
}

/**
 * **What the program's offer waits for, each a row:** the program on, a
 * plan picked, and App Store Connect connected. Until then nothing touches
 * Apple.
 */
const offerWaits: readonly Wait<OfferReadiness>[] = [
  { why: () => "the creator program is off", waits: (r) => !r.enabled },
  { why: () => "no plan is picked", waits: (r) => r.appleSubscriptionId === null },
  {
    why: () => "App Store Connect's connection isn't checked ok",
    waits: (r) => !r.appleConnected,
  },
];

/** Why the program's offer can't be made yet, or null when it can. */
export const offerWaitOf = (readiness: OfferReadiness): string | null =>
  firstWait(offerWaits, readiness);

/** What a creator's code is read against: their deal, their word, and the program's offer as it stands. */
export interface CodeReadiness {
  deal: { acceptedAt: Date | null; status: DealStatus };
  /** The word the creator chose, or null before they have. */
  word: string | null;
  /** The program's offer: its status once Piggy has asked for it, or why it waits. */
  offer: { status: ProgramOfferStatus } | { waits: string };
}

const offerStatusWords: Record<ProgramOfferStatus, string> = {
  making: "the program's offer is being made",
  active: "",
  failed: "the program's offer failed; retry it on the Program page",
};

/**
 * **What a creator's code waits for, each a row** (nothing at
 * Apple before the creator has signed, nor before they have chosen their
 * word): the signature, the word, a deal still running, and
 * the program's offer active at Apple.
 */
const codeWaits: readonly Wait<CodeReadiness>[] = [
  { why: () => "the deal isn't signed yet", waits: ({ deal }) => deal.acceptedAt === null },
  {
    why: () => "waiting for the creator to choose a code",
    waits: ({ word }) => word === null,
  },
  { why: () => "the deal has ended", waits: ({ deal }) => deal.status === "ended" },
  {
    why: ({ offer }) => ("waits" in offer ? offer.waits : offerStatusWords[offer.status]),
    waits: ({ offer }) => "waits" in offer || offer.status !== "active",
  },
];

/** Why a creator's code can't be made yet, or null when it can. */
export const codeWaitOf = (readiness: CodeReadiness): string | null =>
  firstWait(codeWaits, readiness);

/** The word a creator would be given next, were they to return: Apple never takes a word twice (MAYA → MAYA2). */
export const nextWord = (word: Word, taken: (candidate: Word) => boolean): Word => {
  for (const candidate of wordsFrom(word))
    if (candidate !== word && !taken(candidate)) return candidate;
  throw new Error("no word left");
};

/** The note a creator's page keeps when their code is switched off at Apple. */
export const endedCodeNote = (name: string, word: Word, next: Word): string =>
  `The code ${word} is switched off at Apple: the deal ended. Apple never lets a word be used again, so if ${name} returns, they choose a new word with a new deal, such as ${next}.`;

/** Why a word can't be a creator's, each a row: the words the portal answers with. */
export const wordProblems = {
  shape: "A code is letters and digits only, at most 20.",
  taken: "That code is taken. Choose another.",
} as const;
export type WordProblem = keyof typeof wordProblems;

/**
 * **Whether a word may be chosen**: the right shape, and no
 * creator's in the project, ever, ended ones included. The word as it is
 * kept (trimmed, upper-case), or the problem.
 */
export const wordChoice = async (
  text: string,
  taken: (word: Word) => boolean | Promise<boolean>,
): Promise<{ word: Word } | { problem: WordProblem }> => {
  const parsed = Word.safeParse(text);
  if (!parsed.success || parsed.data.length === 0) return { problem: "shape" };
  return (await taken(parsed.data)) ? { problem: "taken" } : { word: parsed.data };
};

// ── Posts, checks and holds ──────────────────────────────────────────────

/** `posts.add`: where a creator posted, and the day. */
export const NewPost = z.object({
  creatorId: z.uuid(),
  url: z.url().max(500),
  platform: CreatorPlatform,
  postedOn: Day,
});
export type NewPost = z.infer<typeof NewPost>;

/** `posts.check`: what a check of a post found. */
export const NewPostCheck = z.object({
  postId: z.uuid(),
  disclosed: z
    .boolean()
    .describe("Whether the post carries its disclosure (#ad, Paid partnership)."),
  claimsOk: z.boolean().describe("Whether it makes no claim the playbook forbids."),
  note: z.string().trim().max(2000).default(""),
  evidenceUrl: z.url().max(500).nullable().default(null),
});
export type NewPostCheck = z.infer<typeof NewPostCheck>;

/**
 * **Why money is held, each a row, and what it holds.** An open hold of a
 * `creator` leaves the creator out of the month's batch; an open hold of a
 * `subscriber` (its `ref` the attribution's id) holds only that
 * subscriber's lines. Held lines wait; none is ever deleted.
 * - `no_tax_form` is opened by the batch for a creator with payable lines
 *   and no completed invite to the provider, and closed when it completes.
 * - `apple_count` is opened by the check for each subscriber beyond Apple's
 *   count of the creator's code, for the owner's look at payday. Nothing closes
 *   it but the owner's hand.
 */
export const holdReasons = {
  post_undisclosed: { title: "A post is missing its disclosure", holds: "creator" },
  no_tax_form: { title: "No tax form on file with {provider}", holds: "creator" },
  apple_count: {
    title: "More subscribers than Apple counted redemptions of the code",
    holds: "subscriber",
  },
} as const satisfies Record<string, { title: string; holds: "creator" | "subscriber" }>;
export type HoldReason = keyof typeof holdReasons;
/** The reasons that hold one subscriber's lines, not their creator. */
export type SubscriberHoldReason = {
  [K in HoldReason]: (typeof holdReasons)[K]["holds"] extends "subscriber" ? K : never;
}[HoldReason];
export const holdReasonKeys = Object.keys(holdReasons) as [HoldReason, ...HoldReason[]];

/** A hold's words, the program's provider named where they name one. */
export const holdTitle = (reason: HoldReason, provider: Pick<PayoutDeclaration, "title">): string =>
  filled(holdReasons[reason].title, { provider: provider.title });
