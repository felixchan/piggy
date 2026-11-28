import type { Log } from "@piggy/core";
import type { Database, Proposal, Queue, Transaction } from "@piggy/db";
import type { z } from "zod";
import type { Services } from "../services.ts";

/** What a kind may reach besides the database: the pages' address and the signed references (the outbox's). */
export type KindServices = Pick<Services, "pagesUrl" | "references">;

/**
 * What `apply` is given: the transaction that marks the proposal approved,
 * The owner's note, and what the kind may reach besides.
 */
export interface ApplyServices extends KindServices {
  db: Transaction;
  note: string;
}

/** What `approval` reads: the database, and what the kind may reach besides. */
export interface ApprovalServices extends KindServices {
  db: Database;
}

/** What `admit` reads before a payload becomes a proposal. */
export interface AdmitServices {
  db: Database;
}

/** What `after` is given once the approval is committed: never the transaction. */
export interface AfterServices {
  queue: Pick<Queue, "sendCodes" | "sendSettle" | "sendPayouts">;
  log: Log;
}

/**
 * A kind of proposal: something with a consequence an agent may ask for
 * and only the owner approves. Its payload is checked by its schema on the way
 * in, and by `admit` against what Piggy holds (the program's menu), so a
 * payload it refuses never becomes a proposal; `summary` is its one line;
 * `apply` is the one thing approving does, run once inside the approval's
 * transaction, and what it made is the proposal's `ref`. A kind with
 * `changes` lets the owner change those fields of the payload on approval;
 * `apply` gets the payload with them. `after` starts what follows once the
 * approval is committed (an outside call, through the worker), and never
 * fails the approval. `approval` says what approving needs beyond the
 * click (the owner's note, when a batch's check is over its threshold; a
 * pitch the send rules would refuse today): asked before the transaction,
 * so a refusal leaves the proposal waiting; `apply` refuses without it too. The console shows a payload by the kind's view,
 * in its own view table.
 */
/** What a summary is written in: the project's currency, for a kind whose payload carries money. */
export interface SummaryContext {
  currency: string;
}

export interface ProposalKind<P, C extends Partial<P> = Partial<P>> {
  kind: string;
  title: string;
  payload: z.ZodType<P>;
  summary: (payload: P, context: SummaryContext) => string;
  /** Why the payload can't be proposed, in one line; null when it can. */
  admit?: (services: AdmitServices, projectId: string | null, payload: P) => Promise<string | null>;
  changes?: z.ZodType<C>;
  /** Why approving it now is refused, in one line; null when it may be approved. */
  approval?: (
    proposal: Proposal & { payload: P },
    decision: { note: string },
    services: ApprovalServices,
  ) => string | null | Promise<string | null>;
  apply: (services: ApplyServices, proposal: Proposal & { payload: P }) => Promise<{ ref: string }>;
  after?: (services: AfterServices, proposal: Proposal & { payload: P }) => Promise<void>;
}

/** Any kind, whatever its payload: what the registry holds. */
export interface AnyProposalKind {
  kind: string;
  title: string;
  payload: z.ZodType<unknown>;
  summary: (payload: unknown, context: SummaryContext) => string;
  admit: (
    services: AdmitServices,
    projectId: string | null,
    payload: unknown,
  ) => Promise<string | null>;
  /** The fields the owner may change, or none. */
  changes: z.ZodType<Record<string, unknown>> | null;
  approval: (
    proposal: Proposal,
    decision: { note: string },
    services: ApprovalServices,
  ) => Promise<string | null>;
  apply: (
    services: ApplyServices,
    proposal: Proposal,
    changes: Record<string, unknown> | null,
  ) => Promise<{ ref: string }>;
  after: (services: AfterServices, proposal: Proposal) => Promise<void>;
}

/**
 * Binds a kind to its payload's type: the registry calls each hook with the
 * payload checked by the kind's own schema, the owner's changes laid over it.
 */
export const defineProposalKind = <P, C extends Partial<P> = Partial<P>>(
  kind: ProposalKind<P, C>,
): AnyProposalKind => {
  const read = (proposal: Proposal, changes: Record<string, unknown> | null = null) => ({
    ...proposal,
    payload: kind.payload.parse({ ...(proposal.payload as object), ...(changes ?? {}) }),
  });
  return {
    kind: kind.kind,
    title: kind.title,
    payload: kind.payload,
    summary: (payload, context) => kind.summary(kind.payload.parse(payload), context),
    admit: async (services, projectId, payload) =>
      kind.admit ? kind.admit(services, projectId, kind.payload.parse(payload)) : null,
    changes: (kind.changes as z.ZodType<Record<string, unknown>> | undefined) ?? null,
    approval: async (proposal, decision, services) =>
      (await kind.approval?.(read(proposal), decision, services)) ?? null,
    apply: (services, proposal, changes) => kind.apply(services, read(proposal, changes)),
    after: async (services, proposal) => {
      await kind.after?.(services, read(proposal, proposal.changes));
    },
  };
};
