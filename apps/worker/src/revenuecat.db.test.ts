import { randomBytes } from "node:crypto";
import { connectionStore } from "@piggy/connections";
import {
  type Connection,
  connect,
  enqueueImport,
  imports,
  ledger,
  openQueue,
  projects,
  type Queue,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { RECORDED_PROJECT, RECORDED_WINDOW } from "@piggy/importer-revenuecat";
import { keyringOf } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker } from "./worker.ts";

const apiKey = "sk_workerrevenuecat0123456789";
const keyring = keyringOf(randomBytes(32).toString("base64"));

let connection: Connection;
let producer: Queue;
let worker: Awaited<ReturnType<typeof startWorker>>;
let projectId: string;
const logged: string[] = [];

beforeAll(async () => {
  const url = await freshDatabase("worker_revenuecat");
  connection = connect(url);
  producer = await openQueue(url, "producer", "America/Chicago");
  ({ id: projectId } = await projects.create(connection.db, {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  }));
  await connectionStore({ db: connection.db, keyring }).save(projectId, "revenuecat", {
    settings: { projectId: RECORDED_PROJECT },
    secret: { apiKey },
  });
  // The production list of importers, replaying RevenueCat's importer's own recordings.
  worker = await startWorker({
    zone: "America/Chicago",
    databaseUrl: url,
    fetch: "fixtures",
    log: (message, data) => logged.push(JSON.stringify({ message, ...data })),
    keyring,
  });
});

afterAll(async () => {
  await worker?.stop();
  await producer?.stop();
  await connection?.close();
});

const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean, within = 20_000) => {
  const deadline = Date.now() + within;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

/** One import of the recorded window, queued as Run now would, run to its end by the worker. */
const importOnce = async () => {
  const queued = await enqueueImport(connection.db, producer, {
    projectId,
    source: "revenuecat",
    window: RECORDED_WINDOW,
    trigger: "manual",
  });
  return until(
    () => imports.get(connection.db, queued.id),
    (row) => row?.status === "succeeded" || row?.status === "failed",
    IMPORT_WITHIN,
  );
};

/**
 * An import asks RevenueCat's charts domain 16 times (eight charts and their
 * options), held to 20 a minute, so the second import in a row waits its
 * turn for about half a minute.
 */
const IMPORT_WITHIN = 60_000;

/** The window's facts, in one order: the ledger orders them by day only. */
const factsNow = async () =>
  (
    await ledger.facts(connection.db, projectId, {
      from: RECORDED_WINDOW.from,
      until: RECORDED_WINDOW.until,
    })
  ).toSorted((a, b) => {
    const key = (f: typeof a) => `${f.day} ${f.metric} ${JSON.stringify(f.dims)}`;
    return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
  });
const eventsNow = () => ledger.events(connection.db, projectId, { until: new Date() });

describe("RevenueCat's importer, through the real worker on its recordings", () => {
  it("lands the charts as facts and the backfill's paid transactions as events", async () => {
    const done = await importOnce();
    expect(done).toMatchObject({ status: "succeeded", error: null, rowsWritten: 74 });
    const facts = await factsNow();
    expect(facts).toHaveLength(70);
    const metrics = new Set(facts.map((f) => f.metric));
    expect(metrics).toEqual(
      new Set([
        "subs.active",
        "subs.active_trials",
        "subs.mrr",
        "subs.revenue",
        "subs.trials_new",
        "subs.paid_new",
        "subs.churn_actives",
        "subs.churn_expired",
        "subs.transactions",
        "subs.refunds",
      ]),
    );
    expect(facts.every((f) => f.source === "revenuecat")).toBe(true);
    expect((await eventsNow()).map((e) => [e.eventId, e.type, e.environment])).toEqual([
      ["txn:2000000700000002", "purchased", "production"],
      ["txn:2000000700000003", "renewed", "production"],
      ["txn:2000000700000004", "purchased", "production"],
      ["txn:2000000700000005", "purchased", "sandbox"],
    ]);
  });

  it("writes the same rows when the same window is imported again", {
    timeout: 2 * IMPORT_WITHIN,
  }, async () => {
    const facts = await factsNow();
    const events = await eventsNow();
    const again = await importOnce();
    // The facts are upserted; the events are already there, so none is written.
    expect(again).toMatchObject({ status: "succeeded", rowsWritten: 70 });
    expect(await factsNow()).toEqual(facts);
    expect(await eventsNow()).toEqual(events);
  });

  it("logs what it walked, and nothing about the customers or the key", () => {
    const walked = logged.filter((line) => line.includes("revenuecat backfill walked"));
    expect(walked).toHaveLength(2);
    expect(JSON.parse(walked[0] ?? "{}")).toMatchObject({ customers: 3, kept: 4, unpaid: 1 });
    for (const line of logged) {
      expect(line).not.toContain(apiKey);
      expect(line).not.toContain("@example.com");
    }
  });
});
