import { type ConnectorKind, payoutProviders } from "@piggy/connectors";
import type { ProjectWork } from "@piggy/db";

/** What a payout provider's connection wakes: the invites asked for and the payouts approved. */
const payoutWork: readonly ProjectWork[] = ["payeesSync", "payoutsSend"];

/**
 * **What a connection turning ok wakes, by its kind:** the project's work
 * that waited on it, asked of the worker at once rather than at its next
 * schedule. App Store Connect's key lets the waiting
 * creators' offers be made; each payout provider's, the invites asked for
 * and the payouts approved; the mailbox starts being read; SES's, the
 * creators' email that waited.
 */
export const wakes: { readonly [K in ConnectorKind]?: readonly ProjectWork[] } = {
  "app-store-connect": ["codesMake"],
  ...Object.fromEntries(payoutProviders.map((provider) => [provider.kind, payoutWork])),
  gmail: ["outreachRead"],
  ses: ["emailsSend"],
};
