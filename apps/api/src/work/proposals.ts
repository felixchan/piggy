import { currencyOf } from "@piggy/core";
import { type Agent, type Decided, type Proposal, projects, proposals } from "@piggy/db";
import { type Decision, PROPOSAL_DAYS } from "@piggy/door";
import { describeError } from "@piggy/secrets";
import type { AnyProposalKind } from "../proposals/index.ts";
import { getProposalKind } from "../proposals/index.ts";
import type { Services } from "../services.ts";
import { ownerDid } from "./log.ts";

const DAY_MS = 86_400_000;

/** What proposing came to: the proposal, or the kind's one line of why it can't be. */
export type Proposed = { proposal: Proposal } | { refused: string };

/**
 * An agent's proposal of a kind: its payload checked by the kind's schema
 * and by its `admit` (a refusal never becomes a proposal), its summary the
 * kind's line, waiting on the owner for `PROPOSAL_DAYS`.
 */
export const propose = async (
  { db }: Pick<Services, "db">,
  {
    agent,
    kind,
    projectId,
    payload,
  }: {
    agent: Agent;
    kind: AnyProposalKind;
    projectId: string | null;
    payload: unknown;
  },
  now = new Date(),
): Promise<Proposed> => {
  const checked = kind.payload.parse(payload);
  const refused = await kind.admit({ db }, projectId, checked);
  if (refused !== null) return { refused };
  const project = projectId === null ? undefined : await projects.byId(db, projectId);
  const proposal = await proposals.create(db, {
    projectId,
    kind: kind.kind,
    payload: checked,
    summary: kind.summary(checked, { currency: currencyOf(project?.context ?? {}) }),
    proposedBy: agent.id,
    expiresAt: new Date(now.getTime() + PROPOSAL_DAYS * DAY_MS),
  });
  return { proposal };
};

/**
 * What approving came to: approved, failed in applying, refused, not found,
 * or invalid (changes it can't take, or what its kind needs to approve it).
 */
export type Approval = Decided | { failed: Proposal } | { invalid: string };

const sentence: Record<Exclude<Proposal["status"], "waiting">, string> = {
  approved: "It was approved already.",
  declined: "It was declined already.",
  expired: "It expired before it was decided.",
  failed: "It failed when it was approved.",
};

/** Why a proposal couldn't be decided, in one line. */
export const refusedBecause = (status: Exclude<Proposal["status"], "waiting">) => sentence[status];

/**
 * Approves a waiting proposal, with any changes the owner made that its kind
 * allows: its kind's `apply` runs once in the transaction that marks it
 * approved. If `apply` throws, the proposal is failed with the error, and
 * nothing else is written. Once it is committed, the kind's `after` starts
 * what follows, outside it. Every decision is in the action log.
 */
export const approve = async (
  services: Pick<Services, "db" | "log" | "queue" | "pagesUrl" | "references">,
  id: string,
  { note, changes: asked }: Decision,
): Promise<Approval> => {
  const { db, log, pagesUrl, references } = services;
  const found = await proposals.get(db, id);
  if (!found) return { missing: true };
  const kind = getProposalKind(found.kind);
  const changes = changesOf(kind, asked);
  if ("invalid" in changes) return changes;
  const needs =
    found.status === "waiting"
      ? await kind?.approval(found, { note }, { db, pagesUrl, references })
      : null;
  if (needs) return { invalid: needs };
  const logged = {
    tool: "proposals.approve",
    projectId: found.projectId,
    input: { id, note, changes: changes.ok },
  };
  try {
    if (!kind) throw new Error(`no proposal kind "${found.kind}"`);
    const decided = await proposals.approve(
      db,
      id,
      note,
      (tx, waiting) => kind.apply({ db: tx, note, pagesUrl, references }, waiting, changes.ok),
      changes.ok,
    );
    await ownerDid(db, {
      ...logged,
      outcome: "decided" in decided ? "ok" : "refused",
      reason: "refused" in decided ? refusedBecause(decided.refused) : null,
      ref: id,
    });
    if ("decided" in decided) await follow(services, kind, decided.decided);
    return decided;
  } catch (error) {
    const reason = describeError(error);
    log("a proposal failed to apply", { proposalId: id, kind: found.kind, error: reason });
    const failed = await proposals.fail(db, id, note, reason);
    // Decided by another hand meanwhile: not this decision's to mark.
    if (!failed) throw error;
    await ownerDid(db, { ...logged, outcome: "failed", reason, ref: id });
    return { failed };
  }
};

/** The owner's changes, checked by the kind: none, the fields it allows, or why not. */
const changesOf = (
  kind: AnyProposalKind | undefined,
  asked: Decision["changes"],
): { ok: Record<string, unknown> | null } | { invalid: string } => {
  if (asked === null || Object.keys(asked).length === 0) return { ok: null };
  if (!kind?.changes) return { invalid: "This kind of proposal is approved as it is." };
  const parsed = kind.changes.safeParse(asked);
  return parsed.success
    ? { ok: parsed.data }
    : { invalid: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
};

/** What follows an approval, once committed: logged if it fails, never failing the approval. */
const follow = async (
  { queue, log }: Pick<Services, "queue" | "log">,
  kind: AnyProposalKind,
  approved: Proposal,
) => {
  try {
    await kind.after({ queue, log }, approved);
  } catch (error) {
    log("what follows an approval failed", {
      proposalId: approved.id,
      kind: kind.kind,
      error: describeError(error),
    });
  }
};

/** Declines a waiting proposal, with the owner's note; nothing is applied. */
export const decline = async (
  { db }: Pick<Services, "db">,
  id: string,
  { note }: Decision,
): Promise<Decided> => {
  const decided = await proposals.decline(db, id, note);
  if (!("missing" in decided)) {
    await ownerDid(db, {
      tool: "proposals.decline",
      projectId: "decided" in decided ? decided.decided.projectId : null,
      input: { id, note },
      outcome: "decided" in decided ? "ok" : "refused",
      reason: "refused" in decided ? refusedBecause(decided.refused) : null,
      ref: id,
    });
  }
  return decided;
};
