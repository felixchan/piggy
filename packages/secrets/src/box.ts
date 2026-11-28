import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** AES-256-GCM: a 32-byte key, a random 12-byte nonce per seal, a 16-byte tag. */
const ALGORITHM = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

/** The master key could not be used: missing, not base64, or not 32 bytes. */
export class SecretKeyError extends Error {
  override readonly name = "SecretKeyError";
}

/**
 * A sealed secret could not be opened: the ciphertext was changed, it was
 * sealed under another key or for another owner, or its key is unknown.
 */
export class SecretRefused extends Error {
  override readonly name = "SecretRefused";
}

/**
 * The keys a secret can be sealed with, by version. `current` seals; every
 * version opens. Version 1 is `PIGGY_SECRET_KEY`; a rotation adds the next
 * version and re-seals.
 */
export interface Keyring {
  current: number;
  keys: ReadonlyMap<number, Buffer>;
}

/** What is stored: the ciphertext, and the version of the key that sealed it. */
export interface Sealed {
  ciphertext: string;
  version: number;
}

/** A key from its base64 text: exactly 32 bytes. */
export const parseKey = (base64: string): Buffer => {
  const key = Buffer.from(base64.trim(), "base64");
  if (key.length !== KEY_BYTES || key.toString("base64") !== base64.trim()) {
    throw new SecretKeyError(
      `the key must be ${KEY_BYTES} bytes of base64: generate one with openssl rand -base64 32`,
    );
  }
  return key;
};

/** A keyring of one key, version 1. */
export const keyringOf = (base64: string): Keyring => ({
  current: 1,
  keys: new Map([[1, parseKey(base64)]]),
});

/** The keyring from `PIGGY_SECRET_KEY`. */
export const keyringFromEnv = (env: Record<string, string | undefined> = process.env): Keyring => {
  const key = env.PIGGY_SECRET_KEY;
  if (!key) throw new SecretKeyError("PIGGY_SECRET_KEY is not set: see .env.example");
  return keyringOf(key);
};

const keyOf = (keyring: Keyring, version: number): Buffer => {
  const key = keyring.keys.get(version);
  if (!key) throw new SecretRefused(`no key of version ${version}`);
  return key;
};

/**
 * Seals `plaintext` under the current key. `owner` names what the secret
 * belongs to (a connection's project and kind); it is authenticated, not
 * stored, so a ciphertext copied to another owner will not open.
 */
export const seal = (keyring: Keyring, plaintext: string, owner: string): Sealed => {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyOf(keyring, keyring.current), nonce, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(Buffer.from(owner, "utf8"));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ciphertext: Buffer.concat([nonce, body, cipher.getAuthTag()]).toString("base64"),
    version: keyring.current,
  };
};

/** Opens what `seal` made, for the same owner. Anything else is `SecretRefused`. */
export const open = (keyring: Keyring, sealed: Sealed, owner: string): string => {
  const bytes = Buffer.from(sealed.ciphertext, "base64");
  if (bytes.length < NONCE_BYTES + TAG_BYTES)
    throw new SecretRefused("the ciphertext is too short");
  const nonce = bytes.subarray(0, NONCE_BYTES);
  const tag = bytes.subarray(bytes.length - TAG_BYTES);
  const body = bytes.subarray(NONCE_BYTES, bytes.length - TAG_BYTES);
  const decipher = createDecipheriv(ALGORITHM, keyOf(keyring, sealed.version), nonce, {
    authTagLength: TAG_BYTES,
  });
  decipher.setAAD(Buffer.from(owner, "utf8"));
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretRefused("the secret did not open: changed, or sealed under another key");
  }
};
