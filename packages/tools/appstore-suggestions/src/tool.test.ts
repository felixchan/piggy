import type { ToolContext } from "@piggy/core";
import { collect, ownSuggestions, selfRank } from "@piggy/suggestions";
import { describe, expect, it } from "vitest";
import uvIndex from "../fixtures/hints-uv-index-us.json" with { type: "json" };
import uv from "../fixtures/hints-uv-us.json" with { type: "json" };
import { StoreSuggestionsResponseError } from "./apple.ts";
import { SuggestionsInput, SuggestionsOutput } from "./schema.ts";
import { appStoreSuggestions } from "./tool.ts";

const answering = (text: string, status = 200): ToolContext => ({
  fetch: async () => new Response(text, { status }),
  signal: new AbortController().signal,
  log: () => {},
});

const input = SuggestionsInput.parse({ term: "  UV Index ", country: "us" });

describe("the input", () => {
  it("trims and lower-cases the term, and expands only when asked", () => {
    expect(input).toEqual({ term: "uv index", country: "us", expand: false });
  });

  it("names the field it rejects", () => {
    const result = SuggestionsInput.safeParse({ term: " ", country: "zz", expand: "yes" });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      "term",
      "country",
      "expand",
    ]);
  });
});

describe("appStoreSuggestions.run", () => {
  it("asks the store's hints for the term, in the storefront's header", async () => {
    const asked: { url: string; headers: Headers }[] = [];
    await appStoreSuggestions.run(SuggestionsInput.parse({ term: "uv index", country: "au" }), {
      ...answering(uvIndex.text),
      fetch: async (url, init) => {
        asked.push({ url: String(url), headers: new Headers(init?.headers) });
        return new Response(uvIndex.text);
      },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.url).toBe(
      "https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints?clientApplication=Software&term=uv%20index",
    );
    expect(asked[0]?.headers.get("x-apple-store-front")).toBe("143460-1,29");
    // The gentle fetch says who is asking; the tool sets no agent of its own.
    expect(asked[0]?.headers.get("user-agent")).toBeNull();
  });

  it("parses the recorded reply, positioned from 1 in the store's order", async () => {
    const output = SuggestionsOutput.parse(
      await appStoreSuggestions.run(input, answering(uvIndex.text)),
    );
    expect(output.queries.map((q) => q.query)).toEqual(["uv index"]);
    const own = ownSuggestions(output);
    expect(own).toHaveLength(10);
    expect(own.map((s) => s.position)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    // The same order as the owner's phone: the widget first, then the term itself.
    expect(own.slice(0, 2).map((s) => s.term)).toEqual(["uv index widget", "uv index"]);
    expect(selfRank(output)).toBe(2);
  });

  it("reads the XML's escapes as text", async () => {
    const output = await appStoreSuggestions.run(input, answering(uvIndex.text));
    expect(ownSuggestions(output).map((s) => s.term)).toContain("sun safely: uv index & sunburn");
  });

  it("with expand, asks the term and then a to z, in order", async () => {
    const asked: string[] = [];
    const output = await appStoreSuggestions.run(
      SuggestionsInput.parse({ term: "uv", country: "us", expand: true }),
      {
        ...answering(uv.text),
        fetch: async (url) => {
          asked.push(new URL(String(url)).searchParams.get("term") ?? "");
          return new Response(uv.text);
        },
      },
    );
    expect(asked).toHaveLength(27);
    expect(asked.slice(0, 3)).toEqual(["uv", "uv a", "uv b"]);
    expect(output.queries.map((q) => q.query)).toEqual(asked);
    // Every query answered alike, so each suggestion was surfaced by all 27.
    expect(collect(output).every((c) => c.surfacedBy === 27)).toBe(true);
  });

  it("throws the typed error on a body that is not the store's suggestions", async () => {
    for (const body of [
      "not xml at all",
      "<plist><dict><key>title</key><string>x</string></dict></plist>",
    ]) {
      await expect(appStoreSuggestions.run(input, answering(body))).rejects.toBeInstanceOf(
        StoreSuggestionsResponseError,
      );
    }
  });

  it("throws the typed error when the store refuses", async () => {
    await expect(appStoreSuggestions.run(input, answering("", 503))).rejects.toMatchObject({
      name: "StoreSuggestionsResponseError",
      detail: { status: 503 },
    });
  });
});

describe("appStoreSuggestions.prefill", () => {
  it("takes a project's first term and first country", () => {
    expect(
      appStoreSuggestions.prefill?.({
        countries: ["au", "nz"],
        terms: ["sunscreen", "uv index"],
        competitors: [],
      }),
    ).toEqual({ term: "sunscreen", country: "au" });
  });
});

describe("appStoreSuggestions.recordings", () => {
  it("holds both recorded replies, each at the query it answered", async () => {
    const recordings = (await appStoreSuggestions.recordings?.()) ?? [];
    expect(recordings.map((r) => new URL(r.url).searchParams.get("term"))).toEqual([
      "uv",
      "uv index",
    ]);
    expect(recordings.every((r) => r.text?.includes("<plist"))).toBe(true);
  });
});
