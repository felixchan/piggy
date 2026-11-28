import { describe, expect, it } from "vitest";
import { searchInputs } from "./inputs.ts";

describe("searchInputs", () => {
  it("is the product of terms and countries, term by term", () => {
    expect(searchInputs(["uv index", "sunscreen"], ["us", "au"])).toEqual([
      { term: "uv index", country: "us", limit: 50 },
      { term: "uv index", country: "au", limit: 50 },
      { term: "sunscreen", country: "us", limit: 50 },
      { term: "sunscreen", country: "au", limit: 50 },
    ]);
  });
});
