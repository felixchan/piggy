import {
  type CodeStatus,
  type CreatorStage,
  creatorPlatforms,
  creatorStageKeys,
  creatorStages,
  type DealStatus,
  filled,
  freePeriods,
  type HoldReason,
  holdTitle,
  type InviteStatus,
  type PayoutDeclaration,
  type PayoutStatus,
  type ProgramOfferStatus,
  type ProgramSettingKey,
  type ProgramSettings,
  payoutStatusRows,
  type StoreCheckVerdict,
  storeCheckVerdicts,
} from "@piggy/creators";
import { number } from "./format.ts";
import { rampLine, windowLine } from "./outreach.ts";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

interface Badged {
  label: string;
  variant: BadgeVariant;
}

/** Integer hundredths in a currency: 1234 is $12.34 in US dollars, −340 is -$3.40. */
export const cents = (amount: number, currency: string): string =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2 }).format(
    amount / 100,
  );

/** Basis points as a share: 5000 is 50%. */
export const share = (bps: number): string => `${number(bps / 100)}%`;

/** A fraction as a percent to one place: 0.058 is 5.8%. */
export const percent = (fraction: number | null): string =>
  fraction === null ? "–" : `${(fraction * 100).toFixed(1)}%`;

/** The pipeline's stages in the table's order: the open ones first, then the closed. */
export const pipelineStages: readonly CreatorStage[] = [
  ...creatorStageKeys.filter((stage) => creatorStages[stage].open),
  ...creatorStageKeys.filter((stage) => !creatorStages[stage].open),
];

/** A creator's code's status, as its badge says it. */
export const codeBadges: Record<CodeStatus, Badged> = {
  waiting: { label: "Waiting", variant: "outline" },
  making: { label: "Making", variant: "secondary" },
  active: { label: "Active", variant: "default" },
  deactivating: { label: "Ending", variant: "secondary" },
  ended: { label: "Ended", variant: "outline" },
  failed: { label: "Failed", variant: "destructive" },
};

/** The program's offer's status, as its badge says it: waiting until Piggy asks Apple for it. */
export const programOfferBadges: Record<ProgramOfferStatus | "waiting", Badged> = {
  waiting: { label: "Waiting", variant: "outline" },
  making: { label: "Making", variant: "secondary" },
  active: { label: "Active", variant: "default" },
  failed: { label: "Failed", variant: "destructive" },
};

/** A deal's status, as its badge says it. */
export const dealBadges: Record<DealStatus, Badged> = {
  approved: { label: "Approved", variant: "secondary" },
  active: { label: "Active", variant: "default" },
  ended: { label: "Ended", variant: "outline" },
};

/** A channel in one line: where, the handle, and its followers when measured. */
export const channelLine = (channel: {
  platform: keyof typeof creatorPlatforms;
  handle: string;
  followers: number | null;
}): string =>
  `${creatorPlatforms[channel.platform].title} @${channel.handle}${
    channel.followers === null ? "" : ` · ${number(channel.followers)}`
  }`;

/** A wait's words as a sentence: "waiting for the creator to choose a code" → "Waiting for the creator to choose a code." */
export const sentence = (words: string): string =>
  `${words.slice(0, 1).toUpperCase()}${words.slice(1)}.`;

/** A hold's reason, in words, the program's provider named where it names one. */
export const holdLine = (reason: HoldReason, provider: Pick<PayoutDeclaration, "title">): string =>
  holdTitle(reason, provider);

/** What a setting's value is read against: the program's currency and its provider. */
export interface SettingMoney {
  currency: string;
  provider: PayoutDeclaration;
}

/** Each setting's value as the settings page shows it. */
export const settingText: {
  [K in ProgramSettingKey]: (value: ProgramSettings[K], money: SettingMoney) => string;
} = {
  enabled: (on) => (on ? "On" : "Off"),
  shareBps: share,
  windowMonths: (months) => `${months} months`,
  freePeriod: (period) => freePeriods[period].title,
  appleSubscriptionId: (id) => id ?? "None picked",
  androidOfferTag: (tag) => tag ?? "None",
  feeMenuCents: (menu, { currency }) =>
    menu.length === 0 ? "No fees" : menu.map((fee) => cents(fee, currency)).join(", "),
  holdDays: (days) => `${days} days`,
  minimumCents: (amount, { currency }) => cents(amount, currency),
  payday: (day) => `The ${day}${ordinal(day)} of each month`,
  refundGraceDays: (days) => `${days} days`,
  territories: (codes) => codes.map((code) => code.toUpperCase()).join(", "),
  payoutProvider: (_, { provider }) => provider.title,
  taxThresholdCents: (amount, { currency, provider }) =>
    provider.yearEnd === null
      ? "None: the provider files no year-end form"
      : amount === null
        ? `${cents(provider.yearEnd.defaultThresholdCents, currency)}, ${provider.title}'s`
        : cents(amount, currency),
  checkLagDays: (days) => `${days} days`,
  checkThresholdBps: (bps) => share(bps),
  outreachDailyCap: (cap) => `${number(cap)} a day`,
  outreachRamp: rampLine,
  outreachWindow: (window) => `${windowLine(window)}, the recipient's time`,
  followUpDays: (days) => days.map((n) => `${n} days`).join(", then "),
  maxFollowUps: (n) => (n === 0 ? "None" : `${n} at most`),
  pitchReviews: (n) => (n === 0 ? "None: pitches go by the rules" : `The next ${n}`),
  goHost: (host) => host ?? "None: no code pages",
  creatorsHost: (host) => host ?? "None: no invitations",
  androidPackage: (name) => name ?? "None: Android phones see the word",
  agreementVersion: (version) => version ?? "None: no deal can be signed",
  outreachLinkHosts: (hosts) => (hosts.length === 0 ? "None" : hosts.join(", ")),
};

/** A payout's status, as its badge says it: core's title, a variant for how it stands. */
export const payoutBadges: Record<PayoutStatus, Badged> = {
  approved: { label: payoutStatusRows.approved.title, variant: "outline" },
  sending: { label: payoutStatusRows.sending.title, variant: "secondary" },
  awaiting_approval: { label: payoutStatusRows.awaiting_approval.title, variant: "secondary" },
  pending: { label: payoutStatusRows.pending.title, variant: "secondary" },
  sent: { label: payoutStatusRows.sent.title, variant: "default" },
  failed: { label: payoutStatusRows.failed.title, variant: "destructive" },
};

/** A payout's status, as its badge says it, the program's provider named where it names one. */
export const payoutBadge = (
  status: PayoutStatus,
  provider: Pick<PayoutDeclaration, "title">,
): Badged => ({
  ...payoutBadges[status],
  label: filled(payoutBadges[status].label, { provider: provider.title }),
});

/** An invite to the payout provider's status, as its badge says it. */
export const inviteBadges: Record<InviteStatus, Badged> = {
  asked: { label: "Being made", variant: "outline" },
  created: { label: "Sent to the creator", variant: "secondary" },
  completed: { label: "Completed", variant: "default" },
  expired: { label: "Expired", variant: "destructive" },
  declined: { label: "Declined", variant: "destructive" },
};

/** The check's verdict, as its badge says it. */
export const checkBadges: Record<StoreCheckVerdict, Badged> = {
  too_early: { label: storeCheckVerdicts.too_early.title, variant: "outline" },
  within: { label: storeCheckVerdicts.within.title, variant: "secondary" },
  over: { label: storeCheckVerdicts.over.title, variant: "destructive" },
};

const signs: Record<string, string> = { "1": "+", "0": "", "-1": "−" };

/** A drift in basis points, as a signed percent to one place: 2500 is +25.0%. */
export const drift = (bps: number | null): string =>
  bps === null ? "–" : `${signs[String(Math.sign(bps))] ?? ""}${Math.abs(bps / 100).toFixed(1)}%`;

const ordinal = (day: number) =>
  day % 10 === 1 && day !== 11
    ? "st"
    : day % 10 === 2 && day !== 12
      ? "nd"
      : day % 10 === 3 && day !== 13
        ? "rd"
        : "th";
