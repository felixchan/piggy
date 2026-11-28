import { proposalKinds } from "@piggy/api/proposals";
import { describe, expect, it } from "vitest";
import { hasProposalView, proposalViewOf } from "./index.ts";

describe("the console's proposal views", () => {
  it("has a view for every kind in the api's registry", () => {
    for (const kind of proposalKinds) expect(hasProposalView(kind.kind), kind.kind).toBe(true);
  });

  it("lets the owner change a payload exactly where the api's kind allows it", () => {
    for (const kind of proposalKinds) {
      expect(proposalViewOf(kind.kind).changes !== null, kind.kind).toBe(kind.changes !== null);
    }
  });
});
