import { createHash, randomBytes } from "node:crypto";
import type { KeyRecord } from "@piggy/db";

/** What every door key begins with, so the redaction knows one by its shape. */
export const KEY_PREFIX = "pig_";

/** A key's hash, as the agent table keeps it: sha256, hex. */
export const hashKey = (key: string): string => createHash("sha256").update(key).digest("hex");

/** What Piggy keeps of a key: its hash, and its first eight characters to tell it apart. */
export const keyRecordOf = (key: string): KeyRecord => ({
  keyHash: hashKey(key),
  keyPrefix: key.slice(0, 8),
});

/**
 * A new key: `pig_` and 32 random bytes in base64url. It is shown to the owner
 * once, when it is made, and never stored or logged; only `keyRecordOf` is
 * kept.
 */
export const makeKey = (): { key: string; record: KeyRecord } => {
  const key = `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, record: keyRecordOf(key) };
};

/** The key an `Authorization: Bearer <key>` header carries, if it carries one. */
export const bearerOf = (header: string | undefined): string | undefined =>
  header?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
