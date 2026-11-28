import { describe, expect, it } from "vitest";
import {
  Caps,
  capDayStart,
  capKeys,
  capLimit,
  capResetsAt,
  caps,
  NewAgent,
  NewTask,
  postCheckTimes,
  scopeKeys,
  scopes,
  taskKinds,
  taskRules,
} from "./door.ts";

describe("the scope registry", () => {
  it("has the door's scopes, creators and outreach among them, each with a title and a line saying what it allows", () => {
    expect(scopeKeys).toEqual(["read", "research", "propose", "tasks", "creators", "outreach"]);
    for (const key of scopeKeys) {
      expect(scopes[key].title.length, key).toBeGreaterThan(0);
      expect(scopes[key].allows, key).toMatch(/\.$/);
    }
  });

  it("refuses an agent with no scope, or one the registry doesn't have", () => {
    expect(NewAgent.safeParse({ name: "assistant", title: "Assistant", scopes: [] }).success).toBe(
      false,
    );
    expect(
      NewAgent.safeParse({ name: "assistant", title: "Assistant", scopes: ["pay"] }).success,
    ).toBe(false);
    expect(NewAgent.parse({ name: "assistant", title: "Assistant", scopes: ["read"] })).toEqual({
      name: "assistant",
      title: "Assistant",
      scopes: ["read"],
      caps: {},
      projects: [],
    });
  });
});

describe("the cap registry", () => {
  it("defaults runs.start to 50, proposals.make to 20, creators.add and posts.add to 50, outreach.send to the program's 30 a day", () => {
    expect(capKeys).toEqual([
      "runs.start",
      "proposals.make",
      "creators.add",
      "posts.add",
      "outreach.send",
    ]);
    expect(capLimit({}, "outreach.send")).toBe(30);
    expect(capLimit({}, "runs.start")).toBe(50);
    expect(capLimit({}, "proposals.make")).toBe(20);
    expect(capLimit({}, "creators.add")).toBe(50);
    expect(capLimit({}, "posts.add")).toBe(50);
    expect(caps["runs.start"].title).toBe("Runs started");
  });

  it("takes an agent's own limit over the default, zero included", () => {
    expect(capLimit({ "runs.start": 5 }, "runs.start")).toBe(5);
    expect(capLimit({ "proposals.make": 0 }, "proposals.make")).toBe(0);
    expect(capLimit({ "runs.start": 5 }, "proposals.make")).toBe(20);
  });

  it("refuses a cap the registry doesn't have, or a negative one", () => {
    expect(Caps.safeParse({ "posts.send": 3 }).success).toBe(false);
    expect(Caps.safeParse({ "runs.start": -1 }).success).toBe(false);
  });

  it("counts a day from midnight UTC, and resets at the next", () => {
    const now = new Date("2026-10-30T23:59:59.999Z");
    expect(capDayStart(now).toISOString()).toBe("2026-10-30T00:00:00.000Z");
    expect(capResetsAt(now).toISOString()).toBe("2026-10-31T00:00:00.000Z");
    expect(capDayStart(new Date("2026-10-31T00:00:00.000Z")).toISOString()).toBe(
      "2026-10-31T00:00:00.000Z",
    );
  });
});

describe("a task", () => {
  it("is written by hand as an ask, its project, assignee and due day optional", () => {
    expect(Object.keys(taskKinds)).toEqual([
      "ask",
      "check_post",
      "answer",
      "follow_up",
      "renew_tax_form",
      "invite",
    ]);
    expect(NewTask.parse({ title: " Find twenty sunscreen creators in Australia " })).toEqual({
      project: null,
      title: "Find twenty sunscreen creators in Australia",
      body: "",
      assignee: null,
      dueAt: null,
    });
    expect(NewTask.safeParse({ title: "x", dueAt: "next week" }).success).toBe(false);
  });
});

describe("check_post's times", () => {
  const posted = new Date("2026-01-10T00:00:00Z");
  const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

  it("are 24 hours and 7 days after the post", () => {
    expect(postCheckTimes(posted, null, day("2026-01-17"))).toEqual([
      day("2026-01-11"),
      day("2026-01-17"),
    ]);
    expect(postCheckTimes(posted, null, day("2026-01-10"))).toEqual([]);
  });

  it("then every 30 days while the deal runs", () => {
    expect(postCheckTimes(posted, null, day("2026-04-17"))).toEqual([
      day("2026-01-11"),
      day("2026-01-17"),
      day("2026-02-16"),
      day("2026-03-18"),
      day("2026-04-17"),
    ]);
  });

  it("and for three months after the deal ends, then never", () => {
    // Ended February 1: checks run to May 1.
    const times = postCheckTimes(posted, day("2026-02-01"), day("2027-01-01"));
    expect(times).toEqual([
      day("2026-01-11"),
      day("2026-01-17"),
      day("2026-02-16"),
      day("2026-03-18"),
      day("2026-04-17"),
    ]);
    expect(times.at(-1)?.getTime()).toBeLessThanOrEqual(day("2026-05-01").getTime());
    expect(taskRules.check_post.kind).toBe("check_post");
  });
});
