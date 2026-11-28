import { describe, expect, it } from "vitest";
import { webSuggestionsInputs } from "./inputs.ts";

describe("webSuggestionsInputs", () => {
  it("is the product of terms and countries, term by term, in English", () => {
    expect(webSuggestionsInputs(["uv index", "sunscreen"], ["us", "au"])).toEqual([
      { term: "uv index", country: "us", language: "en", expand: false },
      { term: "uv index", country: "au", language: "en", expand: false },
      { term: "sunscreen", country: "us", language: "en", expand: false },
      { term: "sunscreen", country: "au", language: "en", expand: false },
    ]);
  });

  it("carries the language and the expand toggle to every input", () => {
    expect(webSuggestionsInputs(["uv"], ["jp"], { language: "ja", expand: true })).toEqual([
      { term: "uv", country: "jp", language: "ja", expand: true },
    ]);
  });
});
