import { createHash } from "node:crypto";
import { scopeKeys } from "@piggy/door";
import { describeError, jsonLog } from "@piggy/secrets";
import { describe, expect, it } from "vitest";
import {
  changeProposal,
  dealProposal,
  payoutBatchProposal,
  proposalKinds,
} from "../proposals/index.ts";
import { sameInput } from "./call.ts";
import { bearerOf, hashKey, makeKey } from "./keys.ts";
import { doorTools, doorToolsFor, doorToolsUnder } from "./registry.ts";

describe("a door key", () => {
  it("is pig_ and 32 random bytes in base64url, kept only as its sha256 and its first eight characters", () => {
    const { key, record } = makeKey();
    expect(key).toMatch(/^pig_[A-Za-z0-9_-]{43}$/);
    expect(record.keyHash).toBe(createHash("sha256").update(key).digest("hex"));
    expect(record.keyHash).toBe(hashKey(key));
    expect(record.keyPrefix).toBe(key.slice(0, 8));
    expect(JSON.stringify(record)).not.toContain(key.slice(8));
    expect(makeKey().key).not.toBe(key);
  });

  it("never appears in a log line or an error", () => {
    const { key } = makeKey();
    const lines: string[] = [];
    const log = jsonLog((line) => lines.push(line));
    log("made an agent", { made: { key }, header: `Bearer ${key}` });
    log("refused", { error: new Error(`no agent has the key ${key}`) });
    expect(lines.join("\n")).not.toContain(key.slice(4));
    expect(describeError(new Error(`bad key ${key}`))).not.toContain(key.slice(4));
  });

  it("is read from a bearer header, and from nothing else", () => {
    expect(bearerOf("Bearer pig_abc")).toBe("pig_abc");
    expect(bearerOf("bearer   pig_abc ")).toBe("pig_abc");
    expect(bearerOf("Basic pig_abc")).toBeUndefined();
    expect(bearerOf(undefined)).toBeUndefined();
  });
});

describe("the door tools registry", () => {
  const names = (scopes: Parameters<typeof doorToolsFor>[0]) =>
    doorToolsFor(scopes).map((tool) => tool.name);

  it("lists only what an agent's scopes open, and door.whoami to every agent", () => {
    expect(names([])).toEqual(["door.whoami"]);
    expect(names(["read"])).toEqual([
      "door.whoami",
      "projects.list",
      "project.get",
      "numbers.read",
      "changes.list",
      "tools.list",
      "runs.get",
      "runs.list",
      "program.get",
      "creators.list",
      "creators.get",
      "playbook.read",
      "outreach.thread",
    ]);
    expect(names(["research"])).toEqual(["door.whoami", "runs.start"]);
    expect(names(["propose"])).toEqual([
      "door.whoami",
      "changes.propose",
      "proposals.get",
      "proposals.list",
      "deals.propose",
      "deals.status",
    ]);
    expect(names(["tasks"])).toEqual(["door.whoami", "tasks.next", "tasks.done", "tasks.release"]);
    expect(names(["creators"])).toEqual([
      "door.whoami",
      "creators.add",
      "creators.update",
      "creators.note",
      "channels.measure",
      "creators.move",
      "posts.add",
      "posts.check",
    ]);
    expect(names(["outreach"])).toEqual(["door.whoami", "outreach.send", "outreach.classify"]);
    expect(names([...scopeKeys])).toEqual(doorTools.map((tool) => tool.name));
  });

  it("gives every write an idempotency key, and no read one", () => {
    for (const tool of doorTools) {
      const shape = Object.keys(tool.accepts.shape);
      expect(shape.includes("idempotencyKey"), tool.name).toBe(tool.writes);
      expect(tool.annotations.destructiveHint, tool.name).toBe(false);
      expect(tool.annotations.readOnlyHint, tool.name).toBe(!tool.writes);
    }
    const accepts = doorTools.find((tool) => tool.name === "runs.start")?.accepts;
    expect(accepts?.safeParse({ tool: "x", input: {} }).success).toBe(false);
    expect(accepts?.safeParse({ tool: "x", input: {}, idempotencyKey: "" }).success).toBe(false);
    expect(
      accepts?.safeParse({ tool: "x", input: {}, idempotencyKey: "k".repeat(101) }).success,
    ).toBe(false);
    expect(accepts?.safeParse({ tool: "x", input: {}, idempotencyKey: "k-1" }).success).toBe(true);
  });

  it("names each cap's door tools", () => {
    expect(doorToolsUnder("runs.start").map((tool) => tool.name)).toEqual(["runs.start"]);
    expect(doorToolsUnder("proposals.make").map((tool) => tool.name)).toEqual([
      "changes.propose",
      "deals.propose",
    ]);
    expect(doorToolsUnder("creators.add").map((tool) => tool.name)).toEqual(["creators.add"]);
    expect(doorToolsUnder("posts.add").map((tool) => tool.name)).toEqual(["posts.add"]);
  });
});

describe("idempotency", () => {
  it("knows the same input again, whatever the order of its fields, and another input", () => {
    const first = {
      project: "tidewise",
      day: "2026-10-30",
      kind: "post",
      title: "A post",
      note: "",
    };
    const logged = JSON.parse(JSON.stringify(first));
    expect(
      sameInput(logged, {
        title: "A post",
        note: "",
        kind: "post",
        day: "2026-10-30",
        project: "tidewise",
      }),
    ).toBe(true);
    expect(sameInput(logged, { ...first, title: "Another post" })).toBe(false);
    // The log holds it redacted, and the comparison reads it the same way.
    expect(sameInput({ token: "[redacted]" }, { token: "anything" })).toBe(true);
  });
});

describe("the proposal kinds", () => {
  it("has the change, deal, payout_batch and pitch kinds; the change's payload a change and its summary one line", () => {
    expect(proposalKinds.map((kind) => kind.kind)).toEqual([
      "change",
      "deal",
      "payout_batch",
      "pitch",
    ]);
    expect(changeProposal.changes).toBeNull();
    const payload = { day: "2026-10-30", kind: "post", title: " Maya's first video " };
    expect(changeProposal.payload.parse(payload)).toEqual({
      day: "2026-10-30",
      kind: "post",
      title: "Maya's first video",
      note: "",
    });
    expect(changeProposal.summary(payload, { currency: "USD" })).toBe(
      "2026-10-30 · post: Maya's first video",
    );
    expect(changeProposal.payload.safeParse({ ...payload, kind: "launch" }).success).toBe(false);
    expect(changeProposal.payload.safeParse({ ...payload, day: "30 Oct" }).success).toBe(false);
  });
});

describe("the deal kind", () => {
  const deal = {
    creatorId: "8c1f5c3e-5c55-4c3b-9a8e-0b3f1d2a4e10",
    creatorName: "Maya",
    shareBps: 5000,
    windowMonths: 12,
    freePeriod: "ONE_MONTH",
    feeCents: 10000,
  };

  it("sums its numbers up in one line, and lets the owner change only the numbers", () => {
    expect(dealProposal.summary(deal, { currency: "USD" })).toBe(
      "Maya: 50% for 12 months, free 1 month, fee $100.00",
    );
    expect(dealProposal.changes?.parse({ shareBps: 6000, feeCents: null })).toEqual({
      shareBps: 6000,
      feeCents: null,
    });
    expect(dealProposal.changes?.parse({ creatorId: "someone else" })).toEqual({});
    expect(dealProposal.changes?.safeParse({ freePeriod: "SIX_MONTHS" }).success).toBe(false);
  });
});

describe("the payout_batch kind", () => {
  const batch = (verdict: "within" | "over" | "too_early") => ({
    period: "2026-10",
    asOf: "2026-10-15T14:00:00.000Z",
    payouts: [
      {
        creatorId: "8c1f5c3e-5c55-4c3b-9a8e-0b3f1d2a4e10",
        creatorName: "Maya",
        amountCents: 3400,
        paymentMethod: "ach",
        lineIds: ["8c1f5c3e-5c55-4c3b-9a8e-0b3f1d2a4e11"],
      },
    ],
    carried: [],
    check: {
      verdict,
      paidCents: 100_000,
      owedCents: 130_000,
      deposits: 3,
      driftBps: 3000,
      thresholdBps: 1000,
      paidWindow: { from: "2026-07-17T14:00:00.000Z", until: "2026-10-15T14:00:00.000Z" },
      owedWindow: { from: "2026-06-12T14:00:00.000Z", until: "2026-09-10T14:00:00.000Z" },
    },
  });
  const proposalOf = (payload: unknown) =>
    ({ payload }) as Parameters<typeof payoutBatchProposal.approval>[0];

  it("sums the month up in one line, and is approved as it is", () => {
    expect(payoutBatchProposal.summary(batch("within"), { currency: "USD" })).toBe(
      "Payouts for 2026-10: $34.00 to 1 creator",
    );
    expect(payoutBatchProposal.changes).toBeNull();
  });

  it("needs the owner's note to be approved only when the check is over its threshold", async () => {
    // The batch's approval reads nothing but its payload and the note.
    const kindServices = {
      db: {} as never,
      pagesUrl: null,
      references: { sign: () => "", read: () => undefined },
    };
    const approval = (kind: Parameters<typeof batch>[0], note: string) =>
      payoutBatchProposal.approval(proposalOf(batch(kind)), { note }, kindServices);
    expect(await approval("within", "")).toBeNull();
    expect(await approval("too_early", "")).toBeNull();
    expect(await approval("over", "")).toMatch(/needs a note/);
    expect(await approval("over", "Apple paid late")).toBeNull();
  });
});
