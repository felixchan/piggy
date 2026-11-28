import { proposalStatuses, taskStatuses } from "@piggy/door";
import { describe, expect, it } from "vitest";
import { actionLine, capsOf, connectionLines, proposalBadges, taskBadges } from "./door.ts";

describe("the door's words", () => {
  it("has a badge for every proposal and task status", () => {
    expect(Object.keys(proposalBadges).sort()).toEqual([...proposalStatuses].sort());
    expect(Object.keys(taskBadges).sort()).toEqual([...taskStatuses].sort());
    expect(proposalBadges.failed.variant).toBe("destructive");
  });

  it("says a day's reads by their count, and a refusal by its reason", () => {
    expect(actionLine({ day: "2026-10-30", count: 3, reason: null, ref: null })).toBe(
      "3 reads on 2026-10-30",
    );
    expect(actionLine({ day: "2026-10-30", count: 1, reason: null, ref: null })).toBe(
      "1 read on 2026-10-30",
    );
    expect(
      actionLine({ day: null, count: 1, reason: 'this key lacks the scope "tasks"', ref: null }),
    ).toBe('this key lacks the scope "tasks"');
    expect(
      actionLine({
        day: null,
        count: 1,
        reason: null,
        ref: "0d4f5a1e-1111-2222-3333-444455556666",
      }),
    ).toBe("made 0d4f5a1e");
  });

  it("sends only the caps that were set", () => {
    expect(capsOf({ "runs.start": "10", "proposals.make": " " })).toEqual({ "runs.start": 10 });
  });

  it("gives an agent its address and its key as one text", () => {
    expect(connectionLines("http://127.0.0.1:4310/mcp", "pig_x")).toBe(
      "MCP server: http://127.0.0.1:4310/mcp\nAuthorization: Bearer pig_x",
    );
  });
});
