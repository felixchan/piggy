import type { ToolContext } from "@piggy/core";
import { collect, ownSuggestions, selfRank } from "@piggy/suggestions";
import { describe, expect, it } from "vitest";
import uvIndex from "../fixtures/complete-uv-index-us.json" with { type: "json" };
import { WebSuggestionsResponseError } from "./google.ts";
import { WebSuggestionsInput, WebSuggestionsOutput } from "./schema.ts";
import { webSuggestions } from "./tool.ts";

const answering = (
  body: BodyInit,
  status = 200,
  contentType = uvIndex.contentType,
): ToolContext => ({
  fetch: async () => new Response(body, { status, headers: { "content-type": contentType } }),
  signal: new AbortController().signal,
  log: () => {},
});

const input = WebSuggestionsInput.parse({ term: "  UV Index ", country: "us" });

describe("the input", () => {
  it("trims and lower-cases the term, asks in English, and expands only when asked", () => {
    expect(input).toEqual({ term: "uv index", country: "us", language: "en", expand: false });
  });

  it("names the field it rejects", () => {
    const result = WebSuggestionsInput.safeParse({
      term: " ",
      country: "zz",
      language: "xx",
      expand: "yes",
    });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual([
      "term",
      "country",
      "language",
      "expand",
    ]);
  });
});

describe("webSuggestions.run", () => {
  it("asks Google for the term, with the country as gl and the language as hl", async () => {
    const asked: { url: string; headers: Headers }[] = [];
    await webSuggestions.run(
      WebSuggestionsInput.parse({ term: "uv index", country: "au", language: "fr" }),
      {
        ...answering(uvIndex.text),
        fetch: async (url, init) => {
          asked.push({ url: String(url), headers: new Headers(init?.headers) });
          return new Response(uvIndex.text);
        },
      },
    );
    expect(asked.map((a) => a.url)).toEqual([
      "https://suggestqueries.google.com/complete/search?client=firefox&hl=fr&gl=au&q=uv%20index",
    ]);
    // The gentle fetch says who is asking; the tool sets no agent of its own.
    expect(asked[0]?.headers.get("user-agent")).toBeNull();
  });

  it("keeps every suggestion as it came, positioned from 1 in Google's order", async () => {
    const output = WebSuggestionsOutput.parse(
      await webSuggestions.run(input, answering(uvIndex.text)),
    );
    expect(output).toMatchObject({ term: "uv index", country: "us", language: "en" });
    const own = ownSuggestions(output);
    expect(own.map((s) => s.position)).toEqual(Array.from({ length: 10 }, (_, i) => i + 1));
    // The reply leans to where the request came from: the places stay in.
    expect(own.map((s) => s.term)).toEqual([
      "uv index today",
      "uv index",
      "uv index today st louis",
      "uv index today chesterfield",
      "uv index st louis",
      "uv index right now",
      "uv index now",
      "uv index tomorrow",
      "uv index scale",
      "uv index st peters mo",
    ]);
    expect(selfRank(output)).toBe(2);
  });

  it("decodes the body in the character set its headers name", async () => {
    const latin1 = Uint8Array.from([
      ...new TextEncoder().encode('["creme",["cr'),
      0xe8, // è in ISO-8859-1
      ...new TextEncoder().encode('me brulee"],[],{}]'),
    ]);
    const output = await webSuggestions.run(
      WebSuggestionsInput.parse({ term: "creme", country: "fr", language: "fr" }),
      answering(latin1, 200, "text/javascript; charset=ISO-8859-1"),
    );
    expect(ownSuggestions(output).map((s) => s.term)).toEqual(["crème brulee"]);
  });

  it("with expand, asks the term and then a to z, in order", async () => {
    const asked: string[] = [];
    const output = await webSuggestions.run(
      WebSuggestionsInput.parse({ term: "uv index", country: "us", expand: true }),
      {
        ...answering(uvIndex.text),
        fetch: async (url) => {
          asked.push(new URL(String(url)).searchParams.get("q") ?? "");
          return new Response(uvIndex.text);
        },
      },
    );
    expect(asked).toHaveLength(27);
    expect(asked.slice(0, 3)).toEqual(["uv index", "uv index a", "uv index b"]);
    expect(output.queries.map((q) => q.query)).toEqual(asked);
    expect(collect(output).every((c) => c.surfacedBy === 27)).toBe(true);
  });

  it("throws the typed error on a body that is not Google's suggestions", async () => {
    for (const body of ["not json", '{"query":"uv"}', '["uv",[1,2]]']) {
      await expect(webSuggestions.run(input, answering(body))).rejects.toBeInstanceOf(
        WebSuggestionsResponseError,
      );
    }
  });

  it("throws the typed error when Google refuses", async () => {
    await expect(webSuggestions.run(input, answering("", 429))).rejects.toMatchObject({
      name: "WebSuggestionsResponseError",
      detail: { status: 429 },
    });
  });
});

describe("webSuggestions.prefill", () => {
  it("takes a project's first term and first country", () => {
    expect(
      webSuggestions.prefill?.({ countries: ["au", "nz"], terms: ["sunscreen"], competitors: [] }),
    ).toEqual({ term: "sunscreen", country: "au" });
  });
});

describe("webSuggestions.recordings", () => {
  it("holds the recorded reply at the question it answered", async () => {
    const recordings = (await webSuggestions.recordings?.()) ?? [];
    expect(recordings.map((r) => Object.fromEntries(new URL(r.url).searchParams))).toEqual([
      { client: "firefox", hl: "en", gl: "us", q: "uv index" },
    ]);
  });
});
