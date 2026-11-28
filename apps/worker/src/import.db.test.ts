import { randomBytes } from "node:crypto";
import { connectionStore } from "@piggy/connections";
import { appStoreConnect } from "@piggy/connector-app-store-connect";
import { revenueCat } from "@piggy/connector-revenuecat";
import { defineImporter } from "@piggy/core";
import {
  type Connection,
  connect,
  imports,
  ledger,
  openQueue,
  projects,
  type Queue,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { importService } from "@piggy/imports";
import { keyringOf } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { startWorker } from "./worker.ts";

const apiKey = "sk_workerfixture0123456789";
const keyring = keyringOf(randomBytes(32).toString("base64"));
const chartUrl = "https://api.revenuecat.com/v2/projects/proj1/charts/actives";

/**
 * A test's own importer, never in the production list: one recorded call,
 * then a fact per day of the reply and one subscriber's purchase.
 */
const fixture = defineImporter(revenueCat, {
  currencies: ["USD"],
  title: "Fixture",
  metrics: ["subs.active"],
  events: ["purchased"],
  async *run(window, ctx) {
    const url = `https://api.revenuecat.com/v2/projects/${ctx.settings.projectId}/charts/actives`;
    const response = await ctx.fetch(url, {
      headers: { authorization: `Bearer ${ctx.secret.apiKey}` },
      signal: ctx.signal,
    });
    const body = z
      .object({ values: z.array(z.object({ day: z.string(), value: z.number() })) })
      .parse(await response.json());
    ctx.log("fixture read", { days: body.values.length, window });
    for (const { day, value } of body.values) {
      yield { kind: "fact", metric: "subs.active", day, dims: { country: "us" }, value };
    }
    yield {
      kind: "event",
      eventId: "txn:1",
      subscriber: "anon-1",
      type: "purchased",
      price: 9.99,
      environment: "production",
      occurredAt: new Date("2026-10-28T09:00:00Z"),
    };
  },
  recordings: async () => [
    {
      url: chartUrl,
      body: {
        values: [
          { day: "2026-10-27", value: 40 },
          { day: "2026-10-28", value: 42 },
        ],
      },
    },
  ],
});

/** Another of the test's own: its fourth row is a metric it never declared. */
const refused = defineImporter(appStoreConnect, {
  currencies: ["USD"],
  title: "Refused",
  metrics: ["store.downloads"],
  events: [],
  async *run() {
    for (const day of ["2026-10-25", "2026-10-26", "2026-10-27"]) {
      yield { kind: "fact", metric: "store.downloads", day, value: 1 };
    }
    yield { kind: "fact", metric: "store.impressions", day: "2026-10-27", value: 100 };
  },
});

const importers = [fixture, refused];

let connection: Connection;
let producer: Queue;
let worker: Awaited<ReturnType<typeof startWorker>>;
let projectId: string;
const logged: string[] = [];
let release: () => void = () => {};
const held = new Promise<void>((resolve) => {
  release = resolve;
});

beforeAll(async () => {
  const url = await freshDatabase("worker_imports");
  connection = connect(url);
  producer = await openQueue(url, "producer", "America/Chicago");
  ({ id: projectId } = await projects.create(connection.db, {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  }));
  const store = connectionStore({ db: connection.db, keyring });
  await store.save(projectId, "revenuecat", {
    settings: { projectId: "proj1" },
    secret: { apiKey },
  });
  await store.save(projectId, "app-store-connect", {
    settings: { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34" },
    secret: { privateKey: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----" },
  });
  worker = await startWorker({
    zone: "America/Chicago",
    databaseUrl: url,
    fetch: "fixtures",
    log: (message, data) => logged.push(JSON.stringify({ message, ...data })),
    keyring,
    importers,
    batchSize: 2,
    // Hold the importer's call until the test has seen the import running.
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

const service = () =>
  importService({ db: connection.db, queue: producer, importers, zone: "America/Chicago" });

describe("an import, through the real worker on PIGGY_FETCH=fixtures", () => {
  it("goes from queued to running to succeeded, its rows in the ledger", async () => {
    const started = await service().start(projectId, "revenuecat", "manual");
    if (!started.ok) throw new Error(started.reason);
    expect(started.import.status).toBe("queued");

    await until(
      () => imports.get(connection.db, started.import.id),
      (row) => row?.status === "running",
    );
    release();
    const done = await until(
      () => imports.get(connection.db, started.import.id),
      (row) => row?.status === "succeeded",
    );
    expect(done).toMatchObject({ rowsWritten: 3, error: null, trigger: "manual" });
    expect(done?.finishedAt).toBeInstanceOf(Date);

    const facts = await ledger.facts(connection.db, projectId, {
      from: "2026-10-01",
      until: "2026-10-31",
    });
    expect(facts.map((f) => [f.source, f.metric, f.day, f.value])).toEqual([
      ["revenuecat", "subs.active", "2026-10-27", 40],
      ["revenuecat", "subs.active", "2026-10-28", 42],
    ]);
    const events = await ledger.events(connection.db, projectId, { until: new Date() });
    expect(events.map((e) => [e.eventId, e.price])).toEqual([["txn:1", 9.99]]);
  });

  it("fails on a row it didn't declare, keeping the batch before and none of its own", async () => {
    const started = await service().start(projectId, "app-store-connect", "manual");
    if (!started.ok) throw new Error(started.reason);
    const failed = await until(
      () => imports.get(connection.db, started.import.id),
      (row) => row?.status === "failed",
    );
    expect(failed).toMatchObject({
      rowsWritten: 2,
      error: 'RowRefused: app-store-connect did not declare the metric "store.impressions"',
    });
    const facts = await ledger.facts(connection.db, projectId, {
      from: "2026-10-01",
      until: "2026-10-31",
      metrics: ["store.downloads", "store.impressions"],
    });
    expect(facts.map((f) => f.day)).toEqual(["2026-10-25", "2026-10-26"]);
  });

  it("never writes the connection's secret in a log line", () => {
    expect(logged.some((line) => line.includes("import succeeded"))).toBe(true);
    for (const line of logged) expect(line).not.toContain(apiKey);
  });
});
