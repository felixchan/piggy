import { type Connection, connect, enqueueRuns, openQueue, type Queue, runs } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { appStoreSearch, SearchOutput } from "@piggy/tool-appstore-search";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executeRun } from "./execute.ts";
import { startWorker } from "./worker.ts";

let connection: Connection;
let producer: Queue;
let worker: Awaited<ReturnType<typeof startWorker>>;
let release: () => void = () => {};
const held = new Promise<void>((resolve) => {
  release = resolve;
});

beforeAll(async () => {
  const url = await freshDatabase("worker");
  connection = connect(url);
  producer = await openQueue(url, "producer", "America/Chicago");
  worker = await startWorker({
    zone: "America/Chicago",
    databaseUrl: url,
    fetch: "fixtures",
    log: () => {},
    // Hold the tool's call until the test has seen the run running.
    wrapFetch: (fetch) => async (input, init) => {
      await held;
      return fetch(input, init);
    },
  });
});

afterAll(async () => {
  await worker?.stop();
  await producer?.stop();
  await connection?.close();
});

const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean) => {
  const deadline = Date.now() + 20_000;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

describe("the worker, on PIGGY_FETCH=fixtures", () => {
  it("takes a run through its whole life: queued, running, succeeded", async () => {
    const input = appStoreSearch.input.parse({ term: "uv index", country: "nz" });
    const [queued] = await enqueueRuns(connection.db, producer, appStoreSearch, [
      { input, trigger: "manual", projectId: null, watchId: null },
    ]);
    if (!queued) throw new Error("no run");
    expect(queued.status).toBe("queued");

    const running = await until(
      () => runs.get(connection.db, queued.id),
      (run) => run?.status === "running",
    );
    expect(running?.startedAt).toBeInstanceOf(Date);
    expect(running?.attempts).toBe(1);

    release();
    const succeeded = await until(
      () => runs.get(connection.db, queued.id),
      (run) => run?.status === "succeeded",
    );
    const output = SearchOutput.parse(succeeded?.output);
    expect(output).toMatchObject({ term: "uv index", country: "nz", resultCount: 44 });
    expect(output.apps[0]?.rank).toBe(1);
    expect(succeeded?.finishedAt).toBeInstanceOf(Date);
    expect(succeeded?.error).toBeNull();
  });
});

describe("a failing run", () => {
  it("waits for its retry, and fails only on the last attempt", async () => {
    const input = appStoreSearch.input.parse({ term: "uv index", country: "us" });
    const [run] = await runs.insert(connection.db, [
      {
        toolId: appStoreSearch.id,
        toolVersion: appStoreSearch.version,
        input,
        inputKey: "k",
        trigger: "manual",
      },
    ]);
    if (!run) throw new Error("no run");
    const refused = executeRun({
      db: connection.db,
      fetch: async () => new Response("busy", { status: 503 }),
      getTool: () => appStoreSearch,
      log: () => {},
    });
    const attempt = (n: number, lastAttempt: boolean) =>
      refused({ runId: run.id, attempt: n, lastAttempt, signal: new AbortController().signal });

    await expect(attempt(1, false)).rejects.toThrow(/503/);
    expect(await runs.get(connection.db, run.id)).toMatchObject({
      status: "queued",
      attempts: 1,
      error: "AppStoreResponseError: Apple answered 503",
    });

    await expect(attempt(3, true)).rejects.toThrow(/503/);
    const failed = await runs.get(connection.db, run.id);
    expect(failed).toMatchObject({ status: "failed", attempts: 2, output: null });
    expect(failed?.finishedAt).toBeInstanceOf(Date);
  });
});
