import type { ToolContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { pack } from "./pack.ts";
import { KeywordFieldInput, KeywordFieldOutput } from "./schema.ts";
import { keywordField } from "./tool.ts";

const ctx: ToolContext = {
  fetch: async () => {
    throw new Error("the keyword field reads nothing outside");
  },
  signal: new AbortController().signal,
  log: () => {},
};

describe("the input", () => {
  it("trims, lower-cases the terms and the extras, and defaults the rest", () => {
    expect(
      KeywordFieldInput.parse({ title: " Tidewise ", terms: [" UV Index "], exclude: ["UVLens"] }),
    ).toEqual({ title: "Tidewise", subtitle: "", terms: ["uv index"], exclude: ["uvlens"] });
  });

  it("names the field it rejects", () => {
    const result = KeywordFieldInput.safeParse({
      title: "a title far longer than thirty characters",
      subtitle: "x".repeat(31),
      terms: [],
      exclude: ["uv lens"],
    });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      "title",
      "subtitle",
      "terms",
      "exclude",
    ]);
  });
});

describe("keywordField.run", () => {
  it("is the pack, and touches nothing outside", async () => {
    const input = KeywordFieldInput.parse({ title: "Tidewise", terms: ["uv index", "uv free"] });
    const output = KeywordFieldOutput.parse(await keywordField.run(input, ctx));
    expect(output).toEqual(pack(input));
    expect(output.field).toBe("uv,index");
  });

  it("has no recordings: there is nothing outside to replay", () => {
    expect(keywordField.recordings).toBeUndefined();
  });
});

describe("keywordField.prefill", () => {
  it("takes the project's terms, and nothing else", () => {
    expect(
      keywordField.prefill?.({
        countries: ["us"],
        terms: ["sunscreen", "uv index"],
        competitors: [],
      }),
    ).toEqual({ terms: ["sunscreen", "uv index"] });
  });
});
