import { z } from "zod";

/** The currency a project's money is in when its context names none. */
export const DEFAULT_CURRENCY = "USD";

const known = new Set(Intl.supportedValuesOf("currency"));

/** An ISO 4217 code the platform's `Intl` knows: `USD`, `EUR`, `JPY`. */
export const Currency = z
  .string()
  .trim()
  .toUpperCase()
  .refine((code) => known.has(code), "an ISO 4217 currency, such as USD or EUR");
export type Currency = z.infer<typeof Currency>;

/** How many digits a currency's amounts carry after the point, as `Intl` formats it: 2 for USD, 0 for JPY. */
export const minorDigits = (currency: string): number =>
  new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

/**
 * An amount in a currency's own units, signed with "−" when below zero:
 * `$34.00`, `−$3.40`, `€1,204.50`.
 */
export const formatMoney = (amount: number, currency: string): string =>
  `${amount < 0 ? "−" : ""}${new Intl.NumberFormat("en-US", { style: "currency", currency }).format(Math.abs(amount))}`;

/** Integer hundredths as money: 3400 is $34.00 in USD, −340 is −$3.40. */
export const formatCents = (cents: number, currency: string): string =>
  formatMoney(cents / 100, currency);
