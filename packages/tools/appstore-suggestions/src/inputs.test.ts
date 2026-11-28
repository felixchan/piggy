import { describe, expect, it } from "vitest";
import { suggestionsInputs } from "./inputs.ts";

describe("suggestionsInputs", () => {
  it("is the product of terms and countries, term by term", () => {
    expect(suggestionsInputs(["uv index", "sunscreen"], ["us", "au"])).toEqual([
      { term: "uv index", country: "us", expand: false },
      { term: "uv index", country: "au", expand: false },
      { term: "sunscreen", country: "us", expand: false },
      { term: "sunscreen", country: "au", expand: false },
    ]);
  });

  it("carries the expand toggle to every input", () => {
    expect(suggestionsInputs(["uv"], ["nz"], true)).toEqual([
      { term: "uv", country: "nz", expand: true },
    ]);
  });
});
