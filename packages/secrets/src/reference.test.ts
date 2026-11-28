import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { keyringOf } from "./box.ts";
import { readReference, signReference } from "./reference.ts";

const keyring = keyringOf(randomBytes(32).toString("base64"));
const id = randomUUID();

describe("a signed reference", () => {
  it("names its record, and verifies for the owner it was signed for only", () => {
    const token = signReference(keyring, "project-a/unsubscribe", id);
    expect(token).toMatch(/^[\w-]{44}$/);
    const read = readReference(keyring, token);
    expect(read?.id).toBe(id);
    expect(read?.signedFor("project-a/unsubscribe")).toBe(true);
    expect(read?.signedFor("project-b/unsubscribe")).toBe(false);
  });

  it("refuses a changed reference, one of another shape, or one under another key", () => {
    const token = signReference(keyring, "a", id);
    const changed = `${token.slice(0, -2)}${token.endsWith("AA") ? "BB" : "AA"}`;
    expect(readReference(keyring, changed)?.signedFor("a")).toBe(false);
    expect(readReference(keyring, "not-a-reference")).toBeUndefined();
    const other = keyringOf(randomBytes(32).toString("base64"));
    expect(readReference(other, token)?.signedFor("a")).toBe(false);
  });

  it("keeps verifying after a rotation, by the version it carries", () => {
    const token = signReference(keyring, "a", id);
    const rotated = {
      current: 2,
      keys: new Map([...keyring.keys, [2, randomBytes(32)]]),
    };
    expect(readReference(rotated, token)?.signedFor("a")).toBe(true);
    expect(readReference(rotated, signReference(rotated, "a", id))?.signedFor("a")).toBe(true);
  });
});
