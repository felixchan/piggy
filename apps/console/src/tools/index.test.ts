import { tools } from "@piggy/registry";
import { describe, expect, it } from "vitest";
import { inputLabel, viewOf } from "./index.ts";

describe("the console's view table", () => {
  it("has a view module for every tool in the registry", () => {
    for (const tool of tools) expect(viewOf(tool.id), tool.id).toBeDefined();
  });

  it("labels a run's input by its tool's own words, and any other by the shared line", () => {
    const packed = {
      title: "Tidewise: UV Index for Aging",
      subtitle: "Know when to wear sunscreen",
      terms: ["uv index", "sunscreen"],
    };
    expect(inputLabel("keyword-field", packed)).toBe("Tidewise: UV Index for Aging");
    expect(inputLabel("appstore-search", { term: "uv index", country: "us", limit: 50 })).toBe(
      "uv index · us · 50",
    );
    expect(inputLabel("no-such-tool", { term: "uv" })).toBe("uv");
    expect(inputLabel("moments", { country: "au", from: "2026-11-01", days: 120 })).toBe(
      "Australia (au) · 120 days from 2026-11-01",
    );
  });
});
