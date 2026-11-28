import type { ConnectionStore } from "@piggy/connections";
import type { Database } from "@piggy/db";
import type { ImportService } from "@piggy/imports";
import { jsonLog } from "@piggy/secrets";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import type { Services, Session } from "./services.ts";
import { quietQueue } from "./testing.ts";

const owner: Session = {
  user: { id: "u1", email: "owner@piggy.test", name: "Owner", twoFactorEnabled: false },
};
const ownerWithTwoFactor: Session = { user: { ...owner.user, twoFactorEnabled: true } };

const lines: string[] = [];

/** No database behind it: these requests are answered before one is reached. */
const appWith = (session: Session | null, db = {} as Database, requireTwoFactor = false) =>
  createApp({
    db,
    queue: quietQueue,
    auth: {
      handler: async () => new Response("auth"),
      session: async () => session,
    },
    connections: {} as ConnectionStore,
    imports: {} as ImportService,
    fetch: async () => new Response(null, { status: 599 }),
    log: jsonLog((line) => lines.push(line)),
    publicUrl: null,
    doorUrl: "http://piggy.test/mcp",
    pagesUrl: "http://piggy.test",
    references: { sign: () => "", read: () => undefined },
    playbooks: "",
    requireTwoFactor,
    zone: "America/Chicago",
  } satisfies Services);

const post = (path: string, body: unknown) =>
  new Request(`http://piggy.test${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

describe("the api", () => {
  it("answers 401 without a session", async () => {
    const app = appWith(null);
    for (const path of ["/api/tools", "/api/runs", "/api/projects", "/api/watches"]) {
      const response = await app.request(path);
      expect(response.status, path).toBe(401);
      expect(await response.json()).toEqual({ error: "unauthorized" });
    }
  });

  it("where two-factor is required, refuses every route but the session until it is on", async () => {
    const before = appWith(owner, {} as Database, true);
    for (const path of ["/api/tools", "/api/runs", "/api/projects", "/api/agents"]) {
      const response = await before.request(path);
      expect(response.status, path).toBe(403);
      expect(await response.json()).toEqual({
        error: "two-factor first",
        reason: "Turn on two-factor first, in Settings.",
      });
    }
    const session = await before.request("/api/session");
    expect(await session.json()).toEqual({
      user: owner.user,
      twoFactorFirst: true,
      zone: "America/Chicago",
    });

    const after = appWith(ownerWithTwoFactor, {} as Database, true);
    expect((await after.request("/api/tools")).status).toBe(200);
    expect(await (await after.request("/api/session")).json()).toEqual({
      user: ownerWithTwoFactor.user,
      twoFactorFirst: false,
      zone: "America/Chicago",
    });
  });

  it("on the Mac, where it isn't required, lets the owner in without two-factor", async () => {
    const app = appWith(owner);
    expect((await app.request("/api/tools")).status).toBe(200);
    expect(await (await app.request("/api/session")).json()).toEqual({
      user: owner.user,
      twoFactorFirst: false,
      zone: "America/Chicago",
    });
  });

  it("leaves /api/auth to Better Auth", async () => {
    const response = await appWith(null).request("/api/auth/get-session");
    expect(await response.text()).toBe("auth");
  });

  it("answers a bad run input with a 400 that names the field", async () => {
    const response = await appWith(owner).request(
      post("/api/runs", { toolId: "appstore-search", input: { term: "uv index", country: "zz" } }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { issues: { field: string }[] };
    expect(body.issues.map((issue) => issue.field)).toEqual(["input.country"]);
  });

  it("names an unknown tool", async () => {
    const response = await appWith(owner).request(post("/api/runs", { toolId: "nope", input: {} }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: [{ field: "toolId" }] });
  });

  it("names each bad input of a watch by its place", async () => {
    const response = await appWith(owner).request(
      post("/api/watches", {
        name: "w",
        toolId: "appstore-search",
        inputs: [
          { term: "uv index", country: "us" },
          { term: "", country: "au" },
        ],
        cron: "0 7 * * *",
        timezone: "America/Chicago",
      }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issues: [{ field: "inputs.1.term" }] });
  });

  it("names each bad part of a ledger query", async () => {
    const response = await appWith(owner).request(
      "/api/projects/tidewise/ledger/series?metric=store.nothing&from=2026-10-30&until=2026-10-01&by=device",
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { issues: { field: string }[] };
    expect(body.issues.map((issue) => issue.field).sort()).toEqual(["by", "metric", "until"]);
  });

  it("names a bad cron and time zone", async () => {
    const response = await appWith(owner).request(
      post("/api/watches", {
        name: "w",
        toolId: "appstore-search",
        inputs: [{ term: "uv index", country: "us" }],
        cron: "every morning",
        timezone: "Mars/Olympus",
      }),
    );
    expect(response.status).toBe(400);
    const body = (await response.json()) as { issues: { field: string }[] };
    expect(body.issues.map((issue) => issue.field)).toEqual(["cron", "timezone"]);
  });

  it("answers an unexpected error with no detail, and logs it redacted", async () => {
    const leaky = new Error(
      "connect failed: password=hunter2, Authorization: Bearer sk_leak0123456789",
    );
    const db = {
      select: () => {
        throw leaky;
      },
    } as unknown as Database;
    const response = await appWith(owner, db).request("/api/projects");
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "internal" });
    const line = lines.at(-1) ?? "";
    expect(JSON.parse(line)).toMatchObject({ message: "request failed", path: "/api/projects" });
    expect(line).toContain("connect failed");
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("sk_leak0123456789");
  });
});
