import {
  type Connection,
  connect,
  enqueueRuns,
  openQueue,
  type Queue,
  RUNS_AT_ONCE,
  runs,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { getTool } from "@piggy/registry";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker } from "./worker.ts";

let connection: Connection;
let producer: Queue;
let worker: Awaited<ReturnType<typeof startWorker>>;
let release: () => void = () => {};
const paced = new Promise<void>((resolve) => {
  release = resolve;
});

const APPLE = "itunes.apple.com";

beforeAll(async () => {
  const url = await freshDatabase("worker_at_once");
  connection = connect(url);
  producer = await openQueue(url, "producer", "America/Chicago");
  worker = await startWorker({
    zone: "America/Chicago",
    databaseUrl: url,
    fetch: "fixtures",
    log: () => {},
    // Apple's host has no token to give: every call to it waits, as behind a refresh's runs.
    wrapFetch: (fetch) => async (input, init) => {
      if (new URL(input instanceof Request ? input.url : input).host === APPLE) await paced;
      return fetch(input, init);
    },
  });
});

afterAll(async () => {
  release();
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

const toolOf = (id: string) => {
  const tool = getTool(id);
  if (!tool) throw new Error(`no tool "${id}"`);
  return tool;
};

const request = (input: unknown) =>
  ({ input, trigger: "manual", projectId: null, watchId: null }) as const;

describe("the worker carries several runs at once", () => {
  it("finishes a run needing no host while runs held to Apple's pace still wait", async () => {
    const search = toolOf("appstore-search");
    const waiting = await enqueueRuns(
      connection.db,
      producer,
      search,
      Array.from({ length: RUNS_AT_ONCE - 1 }, () =>
        request(search.input.parse({ term: "uv index", country: "us" })),
      ),
    );
    const ids = waiting.map((run) => run.id);
    const allRunning = await until(
      () => Promise.all(ids.map((id) => runs.get(connection.db, id))),
      (rows) => rows.every((run) => run?.status === "running"),
    );
    expect(allRunning).toHaveLength(RUNS_AT_ONCE - 1);

    // Queued after them all: packing the keywords reaches no host.
    const keywords = toolOf("keyword-field");
    const [pack] = await enqueueRuns(connection.db, producer, keywords, [
      request(keywords.input.parse({ title: "Tidewise", terms: ["uv index", "sunscreen timer"] })),
    ]);
    if (!pack) throw new Error("no run");
    const packed = await until(
      () => runs.get(connection.db, pack.id),
      (run) => run?.status === "succeeded",
    );
    expect(packed?.status).toBe("succeeded");

    // The searches queued first are still waiting on Apple's pace.
    const still = await Promise.all(ids.map((id) => runs.get(connection.db, id)));
    expect(still.map((run) => run?.status)).toEqual(ids.map(() => "running"));

    release();
    const done = await until(
      () => Promise.all(ids.map((id) => runs.get(connection.db, id))),
      (rows) => rows.every((run) => run?.status === "succeeded"),
    );
    expect(done).toHaveLength(RUNS_AT_ONCE - 1);
  });
});
