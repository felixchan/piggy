import { canonicalJson, inputKey, type RunStatus } from "@piggy/core";
import { type Connection, connect, runs } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { quietQueue, testServices } from "./testing.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;
const sent: string[] = [];

beforeAll(async () => {
  connection = connect(await freshDatabase("board"));
  // The board never reaches out: the test services' fetch throws, so a call here is a bug.
  const queue = {
    ...quietQueue,
    sendRuns: async (ids: readonly string[]) => {
      sent.push(...ids);
    },
  };
  app = createApp(testServices(connection.db, { queue }));
});

afterAll(() => connection?.close());

const call = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

const HOUR = 3_600_000;

/** A run of `toolId` asking `input`, queued `hoursAgo`, left in `status` with `output`. */
const make = async (
  toolId: string,
  input: Record<string, unknown>,
  hoursAgo: number,
  status: RunStatus,
  output: unknown = null,
) => {
  const [made] = await runs.insert(connection.db, [
    {
      toolId,
      toolVersion: 1,
      input,
      inputKey: await inputKey({ id: toolId, version: 1 }, input),
      trigger: "manual",
      queuedAt: new Date(Date.now() - hoursAgo * HOUR),
    },
  ]);
  if (!made) throw new Error("no run");
  if (status === "succeeded") await runs.succeed(connection.db, made.id, output);
  if (status === "failed") await runs.fail(connection.db, made.id, "no");
  return made.id;
};

const fetchedAt = new Date().toISOString();
const asked = (term: string) => ({
  term,
  country: "us",
  fetchedAt,
  queries: [{ query: term, suggestions: [{ position: 1, term }] }],
});

type Board = {
  rows: { term: string; store: { kind: string; run?: { id: string } } }[];
  refresh: { runs: number; minutes: number };
  asking: number;
};
type Queued = { runs: { toolId: string; input: unknown; projectId: string | null }[] };

describe("the term board, on a database", () => {
  let tidewise: { id: string };
  let storeRun: string;

  it("reads each cell's latest run, and counts what a refresh would make", async () => {
    const made = await call<{ project: { id: string } }>("POST", "/api/projects", {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us"], terms: ["uv index", "sunscreen"] },
    });
    tidewise = made.body.project;
    // Fresh: not asked again.
    await make("appstore-search", { term: "uv index", country: "us", limit: 50 }, 1, "succeeded", {
      term: "uv index",
      country: "us",
      fetchedAt,
      resultCount: 0,
      apps: [],
    });
    // Two days old: asked again.
    storeRun = await make(
      "appstore-suggestions",
      { term: "uv index", country: "us", expand: true },
      48,
      "succeeded",
      asked("uv index"),
    );
    // Already being asked: never asked twice.
    await make(
      "web-suggestions",
      { term: "sunscreen", country: "us", language: "en" },
      0,
      "queued",
    );
    // Failed: as good as missing.
    await make("appstore-suggestions", { term: "sunscreen", country: "us" }, 1, "failed");

    const board = await call<Board>("GET", "/api/projects/tidewise/board");
    expect(board.status).toBe(200);
    expect(board.body.rows.map((r) => [r.term, r.store.kind, r.store.run?.id])).toEqual([
      ["uv index", "run", storeRun],
      ["sunscreen", "not run", undefined],
    ]);
    expect(board.body.refresh).toEqual({ runs: 4, minutes: 1 });
    expect(board.body.asking).toBe(1);
  });

  it("refreshes only the missing and day-old cells, filed into the project, and nothing twice", async () => {
    const refreshed = await call<{ queued: number }>(
      "POST",
      "/api/projects/tidewise/board/refresh",
    );
    expect(refreshed.body).toEqual({ queued: 4 });
    const queued = await call<Queued>("GET", "/api/runs?project=tidewise&status=queued");
    const filed = queued.body.runs.map((r) => {
      expect(r.projectId).toBe(tidewise.id);
      return canonicalJson([r.toolId, r.input]);
    });
    expect(filed.sort()).toEqual(
      [
        ["appstore-search", { term: "sunscreen", country: "us", limit: 50 }],
        ["appstore-suggestions", { term: "sunscreen", country: "us", expand: false }],
        ["appstore-suggestions", { term: "uv index", country: "us", expand: false }],
        ["web-suggestions", { term: "uv index", country: "us", language: "en", expand: false }],
      ]
        .map((r) => canonicalJson(r))
        .sort(),
    );
    expect(sent).toHaveLength(4);

    const again = await call<{ queued: number }>("POST", "/api/projects/tidewise/board/refresh");
    expect(again.body).toEqual({ queued: 0 });
    expect(sent).toHaveLength(4);
    const board = await call<Board>("GET", "/api/projects/tidewise/board");
    expect(board.body.refresh).toEqual({ runs: 0, minutes: 0 });
    expect(board.body.asking).toBe(5);
  });

  it("answers 404 for a project that does not exist", async () => {
    expect((await call("GET", "/api/projects/nope/board")).status).toBe(404);
    expect((await call("POST", "/api/projects/nope/board/refresh")).status).toBe(404);
  });

  it("gives a tool's latest succeeded run for one term and country, whatever its case", async () => {
    const latest = await call<{ run: { id: string } | null }>(
      "GET",
      "/api/runs/latest?tool=appstore-suggestions&term=UV%20Index&country=us",
    );
    expect(latest.body.run?.id).toBe(storeRun);
    const none = await call<{ run: null }>(
      "GET",
      "/api/runs/latest?tool=appstore-suggestions&term=sunscreen&country=us",
    );
    expect(none.body.run).toBeNull();
  });
});
