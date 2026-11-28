import type { NewAction } from "@piggy/db";
import { actions, type Database, type Transaction } from "@piggy/db";
import { redact } from "@piggy/secrets";

/** A value as JSON carries it: dates as their ISO text, undefined fields gone. */
export const asJson = <T>(value: T): unknown =>
  value === undefined ? null : JSON.parse(JSON.stringify(value));

/**
 * Writes one row of the action log, its input through `@piggy/secrets`'
 * redaction first: the one way a row is written, by the door and by the
 * owner's routes alike.
 */
export const logAction = (db: Database | Transaction, row: NewAction) =>
  actions.record(db, { ...row, input: asJson(redact(row.input)) });

/** An owner's decision, in the log: the route's name, what it was given, and what it came to. */
export const ownerDid = (
  db: Database,
  row: Omit<NewAction, "actor" | "agentId" | "idempotencyKey" | "result">,
) => logAction(db, { ...row, actor: "owner", agentId: null });
