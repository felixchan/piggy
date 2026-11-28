import { createHmac, timingSafeEqual } from "node:crypto";
import type { Keyring } from "./box.ts";

/**
 * **A signed reference:** a record's id that only Piggy could have made,
 * for a link given to someone outside, such as an unsubscribe. The key
 * signing it is the owner's own (a project's, say), derived from the
 * keyring's, so a reference made for one owner never verifies for another.
 * It never expires; it carries the key's version, so a rotation leaves it
 * good.
 */
const ID_BYTES = 16;
const MAC_BYTES = 16;

const uuidBytes = (id: string): Buffer => Buffer.from(id.replace(/-/g, ""), "hex");

const uuidOf = (bytes: Buffer): string => {
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

const macOf = (
  keyring: Keyring,
  version: number,
  owner: string,
  id: Buffer,
): Buffer | undefined => {
  const key = keyring.keys.get(version);
  if (!key) return undefined;
  const ownerKey = createHmac("sha256", key).update(`piggy-reference/${owner}`).digest();
  return createHmac("sha256", ownerKey).update(id).digest().subarray(0, MAC_BYTES);
};

/** A reference to a record by its uuid, signed for its owner under the current key. */
export const signReference = (keyring: Keyring, owner: string, id: string): string => {
  const bytes = uuidBytes(id);
  if (bytes.length !== ID_BYTES) throw new Error(`not a uuid: ${id}`);
  const mac = macOf(keyring, keyring.current, owner, bytes);
  if (!mac) throw new Error(`no key of version ${keyring.current}`);
  return Buffer.concat([Buffer.from([keyring.current]), bytes, mac]).toString("base64url");
};

/** What a reference names, before its owner is known: its id, and how to check it was signed for one. */
export interface ReadReference {
  id: string;
  signedFor: (owner: string) => boolean;
}

/** A reference read: the id it names, or undefined when it isn't one Piggy's shape. */
export const readReference = (keyring: Keyring, token: string): ReadReference | undefined => {
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length !== 1 + ID_BYTES + MAC_BYTES || bytes.toString("base64url") !== token) {
    return undefined;
  }
  const version = bytes[0] ?? 0;
  const id = bytes.subarray(1, 1 + ID_BYTES);
  const mac = bytes.subarray(1 + ID_BYTES);
  return {
    id: uuidOf(id),
    signedFor: (owner) => {
      const expected = macOf(keyring, version, owner, id);
      return expected !== undefined && timingSafeEqual(expected, mac);
    },
  };
};
