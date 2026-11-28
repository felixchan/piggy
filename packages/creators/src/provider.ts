import { addMonths, type Connector } from "@piggy/core";
import type { z } from "zod";

/**
 * **The payout provider: the one contract a creator program pays
 * through.** A provider declares, as plain data, how it pays each payee
 * (by their country), the tax forms its invites collect, the form it files
 * at a year's end, and the currencies it pays in; and it opens, over a
 * project's connection, the operations the worker asks of it. Piggy never
 * holds a bank detail or a tax id: the provider does. Each one is declared
 * beside its connector and listed in `@piggy/connectors`' `payoutProviders`.
 */

// ── The declaration ──────────────────────────────────────────────────────

/**
 * How a method's payment goes: `direct`, straight through by API, or
 * `approval`, into the provider's approval queue, where a second person
 * approves it.
 */
export type PaymentRoute = "direct" | "approval";

/** One way a provider pays: its title, how it is sent, and the tax form its invite collects. */
export interface PaymentMethodRow {
  title: string;
  route: PaymentRoute;
  taxForm: string;
}

/**
 * One tax form: how many years it stays valid (null: until something
 * changes), and whether its holder is sent the year-end form at the
 * threshold.
 */
export interface TaxFormRow {
  title: string;
  validYears: number | null;
  yearEnd: boolean;
}

/**
 * **The form a provider files at a year's end** for the payees whose tax
 * form carries it, paid its threshold or more in the calendar year: its
 * name, the month it files the year before's, the threshold's default,
 * and the console's words. `{threshold}` and `{year}` are filled in.
 */
export interface YearEndForm {
  /** The form itself, as the provider names it. */
  form: string;
  /** What the console calls them, one and many. */
  one: string;
  many: string;
  /** The month (1–12) it files the year before's: the console's card shows then. */
  month: number;
  defaultThresholdCents: number;
  /** The threshold setting's line. */
  thresholdLine: string;
  /** The card's sentence over the payees it files for. */
  filesLine: string;
  /** The card's sentence when no payee reached the threshold. */
  noneLine: string;
}

/**
 * **What a provider declares, as data:** the api hands it to the console
 * as it is. A payee's method is the one their country names, or `abroad`'s.
 */
export interface PayoutDeclaration {
  /** The connector kind whose connection it pays through. */
  kind: string;
  title: string;
  /** One sentence for the Payouts page: how it sends. */
  summary: string;
  methods: Readonly<Record<string, PaymentMethodRow>>;
  /** The countries (lower-case alpha-2) paid by a method of their own. */
  methodByCountry: Readonly<Record<string, string>>;
  /** Every other country's method. */
  abroad: string;
  taxForms: Readonly<Record<string, TaxFormRow>>;
  yearEnd: YearEndForm | null;
  /** The currencies it pays in (ISO 4217). */
  currencies: readonly string[];
}

/** A provider's words with `{name}`s filled in. */
export const filled = (template: string, values: Readonly<Record<string, string>>): string =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

/** How a payee is paid, from their country (lower-case alpha-2). */
export const paymentMethodOf = (provider: PayoutDeclaration, country: string): string =>
  provider.methodByCountry[country] ?? provider.abroad;

/** A method's row; a method the provider doesn't declare is a bug, so it throws. */
export const methodOf = (provider: PayoutDeclaration, method: string): PaymentMethodRow => {
  const row = provider.methods[method];
  if (!row) throw new Error(`${provider.title} declares no payment method "${method}"`);
  return row;
};

/** The tax form a method's invite collects: a key of the provider's `taxForms`. */
export const taxFormOf = (provider: PayoutDeclaration, method: string): string =>
  methodOf(provider, method).taxForm;

/** A tax form's row; one the provider doesn't declare is a bug, so it throws. */
export const taxFormRowOf = (provider: PayoutDeclaration, form: string): TaxFormRow => {
  const row = provider.taxForms[form];
  if (!row) throw new Error(`${provider.title} declares no tax form "${form}"`);
  return row;
};

/** When a tax form on file since `onFileAt` runs out, or null for one that doesn't. */
export const taxFormExpiresAt = (
  provider: PayoutDeclaration,
  method: string,
  onFileAt: Date,
): Date | null => {
  const { validYears } = taxFormRowOf(provider, taxFormOf(provider, method));
  return validYears === null ? null : addMonths(onFileAt, validYears * 12);
};

/**
 * The provider's year-end form and the threshold it is filed at: the
 * program's own, or the form's default. Null for a provider with none.
 */
export const yearEndOf = (
  program: { taxThresholdCents: number | null },
  provider: Pick<PayoutDeclaration, "yearEnd">,
): { form: YearEndForm; thresholdCents: number } | null =>
  provider.yearEnd === null
    ? null
    : {
        form: provider.yearEnd,
        thresholdCents: program.taxThresholdCents ?? provider.yearEnd.defaultThresholdCents,
      };

/** Why a provider can't pay a program's currency, in one sentence naming both; null when it can. */
export const payCurrencyRefusal = (
  provider: Pick<PayoutDeclaration, "title" | "currencies">,
  currency: string,
): string | null =>
  provider.currencies.includes(currency)
    ? null
    : `${provider.title} pays in ${provider.currencies.join(" or ")}, and this project's currency is ${currency}: Piggy doesn't convert between them.`;

// ── The operations ───────────────────────────────────────────────────────

/** Where a payment stands at the provider, as a payout follows it. */
export type PaymentState = "pending" | "sent" | "failed";

/**
 * One of the account's transactions, in the contract's terms: its state,
 * the provider's own word for it, and, for the stores' deposits, its
 * amount and counterparty. `note` is Piggy's own (the payout's key).
 */
export interface ProviderTransaction {
  id: string;
  state: PaymentState;
  status: string;
  /** Hundredths of the provider's currency; negative for money out. */
  amountCents: number;
  counterparty: string | null;
  note: string | null;
  createdAt: Date;
  postedAt: Date | null;
}

/**
 * A payment in the provider's approval queue: it `waits`, is `approved`
 * (and becomes a transaction, by id when the provider gives one), or
 * anything else the provider says, which fails it with that word.
 */
export interface ProviderRequest {
  id: string;
  outcome: "waits" | "approved" | "refused";
  status: string;
  transactionId: string | null;
}

/** A payment to make: the recipient, the amount, and the payout's key, which makes a retry pay once. */
export interface ProviderSend {
  recipientId: string;
  amountCents: number;
  idempotencyKey: string;
  /** Piggy's own note: the payout's key, so a send whose reply was lost is found again. */
  note: string;
}

export interface ProviderRecipient {
  id: string;
  emails: readonly string[];
}

/** The provider's invite statuses, as a payee keeps them (`InviteStatus` less `asked`). */
export type ProviderInviteStatus = "created" | "completed" | "expired" | "declined";

/** An invite to the provider's own onboarding, where the payee enters their bank and tax details. */
export interface ProviderInvite {
  id: string;
  onboardingUrl: string;
  status: ProviderInviteStatus;
  /** Its recipient once complete, when the provider says. */
  recipientId: string | null;
  contactEmail: string | null;
}

export interface ProviderNewInvite {
  contactEmail: string;
  name: string;
  paymentMethod: string;
  /** False when the creators' portal shows the link instead. */
  sendEmail: boolean;
}

/**
 * **What a send's refusal means:** `reused`, the payout's key was used
 * already (its first answer is read back); `final`, the provider won't
 * change its mind (the payout fails with its words); null, try again.
 */
export type SendRefusal = "reused" | "final" | null;

/** A project's account at the provider, opened: what the worker asks of it. */
export interface PayoutAccount {
  /** Sends a `direct` method's payment straight through. */
  send(method: string, send: ProviderSend): Promise<ProviderTransaction>;
  /** Asks to send an `approval` method's payment, into the approval queue. */
  requestSend(method: string, send: ProviderSend): Promise<ProviderRequest>;
  request(id: string): Promise<ProviderRequest>;
  transaction(id: string): Promise<ProviderTransaction>;
  /** The account's transactions since a moment. */
  transactions(since: Date): Promise<ProviderTransaction[]>;
  recipients(): Promise<ProviderRecipient[]>;
  invite(invite: ProviderNewInvite): Promise<ProviderInvite>;
  inviteOf(id: string): Promise<ProviderInvite>;
  /** The names a store's deposits arrive under. */
  storeNames: readonly string[];
}

/** What opening an account is given: the connection's settings and secret, and the gentle fetch. */
export interface PayoutContext<S, X> {
  settings: S;
  secret: X;
  fetch: typeof fetch;
  signal: AbortSignal;
}

/**
 * **A payout provider:** its declaration, its account opened over a
 * project's connection, and what a send's refusal means.
 */
export interface PayoutProvider<K extends string = string, S = unknown, X = unknown> {
  kind: K;
  declaration: PayoutDeclaration;
  open(ctx: PayoutContext<S, X>): PayoutAccount;
  refusalOf(error: unknown): SendRefusal;
}

export type AnyPayoutProvider = PayoutProvider;

/** A provider for a connector's connection, typed by its settings and secret; its kind is the connector's. */
export const definePayoutProvider = <
  const K extends string,
  S extends z.ZodObject,
  X extends z.ZodObject,
>(
  connector: Connector<S, X, K>,
  spec: Omit<PayoutProvider<K, z.output<S>, z.output<X>>, "kind" | "declaration"> & {
    declaration: Omit<PayoutDeclaration, "kind" | "title">;
  },
): PayoutProvider<K, z.output<S>, z.output<X>> => ({
  ...spec,
  kind: connector.kind,
  declaration: { ...spec.declaration, kind: connector.kind, title: connector.title },
});
