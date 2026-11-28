import { appStoreConnect } from "@piggy/connector-app-store-connect";
import { gmail } from "@piggy/connector-gmail";
import { mercury, mercuryPayouts } from "@piggy/connector-mercury";
import { revenueCat } from "@piggy/connector-revenuecat";
import { searchConsole } from "@piggy/connector-search-console";
import { ses } from "@piggy/connector-ses";
import type { AnyConnector } from "@piggy/core";
import { type AnyPayoutProvider, payCurrencyRefusal } from "@piggy/creators";

/**
 * The one list of connectors. Adding one is its package plus one line
 * here; the table, the api, the worker and the console read nothing else.
 */
export const connectors = [
  appStoreConnect,
  revenueCat,
  searchConsole,
  mercury,
  gmail,
  ses,
] as const;

export type KnownConnector = (typeof connectors)[number];
export type ConnectorKind = KnownConnector["kind"];
/** The connector of one kind, with its own settings and secret types. */
export type ConnectorOf<K extends ConnectorKind> = Extract<KnownConnector, { kind: K }>;

export const connectorKinds = connectors.map((connector) => connector.kind);

const byKind = new Map<string, AnyConnector>(connectors.map((c) => [c.kind, c]));

export const getConnector = (kind: string): AnyConnector | undefined => byKind.get(kind);

export const isConnectorKind = (kind: string): kind is ConnectorKind => byKind.has(kind);

/**
 * The one list of payout providers, each over a connector above. Adding
 * one is its declaration beside its connector plus one line here; a
 * program names its provider by the connector's kind.
 */
export const payoutProviders: readonly AnyPayoutProvider[] = [mercuryPayouts];

const providersByKind = new Map(payoutProviders.map((p) => [p.kind, p]));

/** The provider of a kind, or undefined for one Piggy doesn't know. */
export const getPayoutProvider = (kind: string): AnyPayoutProvider | undefined =>
  providersByKind.get(kind);

/** A program's provider; one Piggy doesn't know is refused when the program is saved, so it throws. */
export const payoutProviderOf = (program: { payoutProvider: string }): AnyPayoutProvider => {
  const provider = getPayoutProvider(program.payoutProvider);
  if (!provider) throw new Error(`Piggy knows no payout provider "${program.payoutProvider}"`);
  return provider;
};

/**
 * **A program's provider, for a project's currency:** the one its
 * `payoutProvider` names, or why its payouts are refused, in a sentence: a
 * provider Piggy doesn't know, or one that doesn't pay in the currency.
 */
export const payoutProviderFor = (
  program: { payoutProvider: string },
  currency: string,
): { provider: AnyPayoutProvider } | { waits: string } => {
  const provider = getPayoutProvider(program.payoutProvider);
  if (!provider) return { waits: `Piggy knows no payout provider "${program.payoutProvider}"` };
  const refused = payCurrencyRefusal(provider.declaration, currency);
  return refused === null ? { provider } : { waits: refused };
};
