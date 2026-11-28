import { describe, expect, it } from "vitest";
import { canonicalJson } from "./canonical-json.ts";
import { inputKey } from "./input-key.ts";

describe("canonicalJson", () => {
  it("prints the same text whatever the key order", () => {
    const a = { term: "uv index", country: "us", limit: 50, nested: { b: 2, a: [{ y: 1, x: 2 }] } };
    const b = { nested: { a: [{ x: 2, y: 1 }], b: 2 }, limit: 50, country: "us", term: "uv index" };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe(
      '{"country":"us","limit":50,"nested":{"a":[{"x":2,"y":1}],"b":2},"term":"uv index"}',
    );
  });

  it("keeps array order, which is meaning", () => {
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });
});

describe("inputKey", () => {
  const tool = { id: "appstore-search", version: 1 };

  it("is the sha256 of id@version:canonicalJson(input)", async () => {
    const key = await inputKey(tool, { term: "uv index", country: "us", limit: 50 });
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).toBe(await inputKey(tool, { limit: 50, country: "us", term: "uv index" }));
  });

  it("changes with the tool's version", async () => {
    const input = { term: "uv index", country: "us", limit: 50 };
    expect(await inputKey(tool, input)).not.toBe(await inputKey({ ...tool, version: 2 }, input));
  });
});
