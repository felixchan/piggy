import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  keyringFromEnv,
  keyringOf,
  open,
  parseKey,
  SecretKeyError,
  SecretRefused,
  seal,
} from "./box.ts";

const newKey = () => randomBytes(32).toString("base64");
const keyring = keyringOf(newKey());
const owner = "project-1/revenuecat";
const secret = JSON.stringify({ apiKey: "sk_abcdefghijklmnop" });

describe("a sealed secret", () => {
  it("opens to what was sealed: a round trip", () => {
    const sealed = seal(keyring, secret, owner);
    expect(sealed.version).toBe(1);
    expect(sealed.ciphertext).not.toContain("sk_");
    expect(open(keyring, sealed, owner)).toBe(secret);
  });

  it("is sealed with a fresh nonce each time", () => {
    expect(seal(keyring, secret, owner).ciphertext).not.toBe(
      seal(keyring, secret, owner).ciphertext,
    );
  });

  it("is refused when its ciphertext was changed", () => {
    const sealed = seal(keyring, secret, owner);
    const bytes = Buffer.from(sealed.ciphertext, "base64");
    bytes[20] = (bytes[20] ?? 0) ^ 1;
    expect(() => open(keyring, { ...sealed, ciphertext: bytes.toString("base64") }, owner)).toThrow(
      SecretRefused,
    );
    expect(() => open(keyring, { ...sealed, ciphertext: "AAAA" }, owner)).toThrow(SecretRefused);
  });

  it("is refused under the wrong key", () => {
    const sealed = seal(keyring, secret, owner);
    expect(() => open(keyringOf(newKey()), sealed, owner)).toThrow(SecretRefused);
  });

  it("is refused for another owner, or a key version it doesn't have", () => {
    const sealed = seal(keyring, secret, owner);
    expect(() => open(keyring, sealed, "project-2/revenuecat")).toThrow(SecretRefused);
    expect(() => open(keyring, { ...sealed, version: 2 }, owner)).toThrow(/no key of version 2/);
  });
});

describe("the master key", () => {
  it("is 32 bytes of base64, from PIGGY_SECRET_KEY", () => {
    const key = newKey();
    expect(parseKey(key)).toHaveLength(32);
    expect(keyringFromEnv({ PIGGY_SECRET_KEY: key }).current).toBe(1);
    expect(() => keyringFromEnv({})).toThrow(/PIGGY_SECRET_KEY is not set/);
    expect(() => parseKey(randomBytes(16).toString("base64"))).toThrow(SecretKeyError);
    expect(() => parseKey("not base64 at all!")).toThrow(SecretKeyError);
  });
});
