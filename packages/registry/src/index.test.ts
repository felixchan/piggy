import { describe, expect, it } from "vitest";
import { getTool, tools } from "./index.ts";

describe("the registry", () => {
  it("finds each tool by its id", () => {
    for (const tool of tools) expect(getTool(tool.id)).toBe(tool);
    expect(getTool("appstore-search")?.title).toBe("App Store search");
  });

  it("holds each id once", () => {
    const ids = tools.map((tool) => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("knows nothing it was not given", () => {
    expect(getTool("nope")).toBeUndefined();
  });
});
