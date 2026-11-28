import type { ConnectionStore } from "@piggy/connections";
import { isConnectorKind, payoutProviderFor } from "@piggy/connectors";
import { currencyOf } from "@piggy/core";
import type { AnyPayoutProvider, PayoutAccount } from "@piggy/creators";
import { connections, creators, type Database, projects } from "@piggy/db";

/** A project's payout provider, opened: the provider, and its account over the project's connection. */
export interface ProjectPayouts {
  provider: AnyPayoutProvider;
  account: PayoutAccount;
}

/**
 * A project's payouts, opened; or why they wait, in a sentence: a
 * provider Piggy doesn't know, a currency it doesn't pay in, or its
 * connection not checked `ok`. Then nothing reaches the provider.
 */
export type PayoutsFor = (
  projectId: string,
  signal: AbortSignal,
) => Promise<ProjectPayouts | { waits: string }>;

/**
 * Opens a project's payouts: the program's provider, from the registry,
 * over the project's connection of its kind, through the gentle fetch.
 */
export const openPayouts =
  ({
    db,
    store,
    fetch,
  }: {
    db: Database;
    store: ConnectionStore;
    fetch: typeof globalThis.fetch;
  }): PayoutsFor =>
  async (projectId, signal) => {
    const project = await projects.byId(db, projectId);
    if (!project) return { waits: "no such project" };
    const program = await creators.program(db, projectId, project.context.countries);
    const chosen = payoutProviderFor(program, currencyOf(project.context));
    if ("waits" in chosen) return chosen;
    const { provider } = chosen;
    const connection = await connections.get(db, projectId, provider.kind);
    if (connection?.status !== "ok" || !isConnectorKind(provider.kind)) {
      return { waits: `${provider.declaration.title}'s connection isn't checked ok` };
    }
    const { settings, secret } = await store.openConnection(projectId, provider.kind);
    return { provider, account: provider.open({ settings, secret, fetch, signal }) };
  };

/** How long a job's calls to the provider may take, in all. */
export const PROVIDER_TIMEOUT_MS = 5 * 60_000;
