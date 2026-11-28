import { generateKeyPairSync, randomBytes } from "node:crypto";
import { connectionStore } from "@piggy/connections";
import { canonicalJson } from "@piggy/core";
import {
  type Connection,
  connect,
  connections,
  enqueueImport,
  imports,
  ledger,
  openQueue,
  projects,
  type Queue,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import {
  CREATE_REQUEST_URL,
  NO_APP_ID,
  RECORDED_APP_ID,
  requestsUrl,
} from "@piggy/importer-app-store-connect";
import { importers } from "@piggy/importers";
import { importService } from "@piggy/imports";
import { keyringOf } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker } from "./worker.ts";

const SOURCE = "app-store-connect";
const keyring = keyringOf(randomBytes(32).toString("base64"));
const privateKey = generateKeyPairSync("ec", { namedCurve: "P-256" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const settings = { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34" };
const window = { from: "2026-10-22", until: "2026-10-28" };

let connection: Connection;
let producer: Queue;
let worker: Awaited<ReturnType<typeof startWorker>>;
/** Tidewise, not in the store yet: no app id. */
let tidewise: string;
/** An app in the store, the recorded one. */
let listed: string;
const logged: string[] = [];
/** Every request the importer made, as `METHOD url`. */
const asked: string[] = [];
/** Whether the next listing of the app's requests answers that it has none. */
let noRequestYet = true;

const projectOf = async (slug: string, name: string) =>
  (
    await projects.create(connection.db, {
      slug,
      name,
      hue: "amber",
      context: { countries: ["us"], competitors: [], terms: [] },
    })
  ).id;

beforeAll(async () => {
  const url = await freshDatabase("worker_asc");
  connection = connect(url);
  producer = await openQueue(url, "producer", "America/Chicago");
  tidewise = await projectOf("tidewise", "Tidewise");
  listed = await projectOf("listed", "Listed");
  const store = connectionStore({ db: connection.db, keyring });
  for (const [projectId, appId] of [
    [tidewise, undefined],
    [listed, RECORDED_APP_ID],
  ] as const) {
    await store.save(projectId, SOURCE, {
      settings: { ...settings, appId },
      secret: { privateKey },
    });
    // As if each connection's check had passed.
    await connections.record(connection.db, projectId, SOURCE, { status: "ok", error: null });
  }
  // The production list of importers, and their recordings: nothing of the test's own.
  worker = await startWorker({
    zone: "America/Chicago",
    databaseUrl: url,
    fetch: "fixtures",
    log: (message, data) => logged.push(JSON.stringify({ message, ...data })),
    keyring,
    wrapFetch: (fetch) => async (input, init) => {
      const request = new Request(input, init);
      asked.push(`${request.method} ${request.url}`);
      if (
        noRequestYet &&
        request.method === "GET" &&
        request.url === requestsUrl(RECORDED_APP_ID)
      ) {
        noRequestYet = false;
        return Response.json({ data: [], links: { self: request.url } });
      }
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

const importWindow = async () => {
  const queued = await enqueueImport(connection.db, producer, {
    projectId: listed,
    source: SOURCE,
    window,
    trigger: "manual",
  });
  return until(
    () => imports.get(connection.db, queued.id),
    (row) => row?.status === "succeeded" || row?.status === "failed",
  );
};

const factLines = async () =>
  (await ledger.facts(connection.db, listed, window))
    .map((f) => `${f.day} ${f.metric} ${canonicalJson(f.dims)} ${f.value}`)
    .sort();

describe("App Store Connect's importer, through the real worker on PIGGY_FETCH=fixtures", () => {
  it("waits for the app id: no schedule, and Run now answers with the sentence", async () => {
    expect(await producer.importScheduleOf({ projectId: tidewise, source: SOURCE })).toBeNull();
    expect(await service().start(tidewise, SOURCE, "manual")).toEqual({
      ok: false,
      reason: NO_APP_ID,
    });
    const [row] = (await service().list(tidewise)).filter((r) => r.source === SOURCE);
    expect(row).toMatchObject({ importer: true, runnable: NO_APP_ID, scheduled: NO_APP_ID });
    // The app in the store, its check passed: scheduled when the worker started.
    expect(await producer.importScheduleOf({ projectId: listed, source: SOURCE })).toEqual({
      cron: "30 6 * * *",
      timezone: "America/Chicago",
    });
  });

  it("asks for the reports when none were asked for, and writes nothing that run", async () => {
    const done = await importWindow();
    expect(done).toMatchObject({ status: "succeeded", rowsWritten: 0, error: null });
    expect(asked).toEqual([`GET ${requestsUrl(RECORDED_APP_ID)}`, `POST ${CREATE_REQUEST_URL}`]);
    expect(await factLines()).toEqual([]);
  });

  it("finds the request it made on the next run, and lands every report's rows as facts", async () => {
    asked.length = 0;
    const done = await importWindow();
    expect(done).toMatchObject({ status: "succeeded", rowsWritten: 20, error: null });
    expect(asked.slice(0, 2)).toEqual([
      `GET ${requestsUrl(RECORDED_APP_ID)}`,
      expect.stringMatching(/\/v1\/analyticsReportRequests\/[0-9a-f-]+\/reports$/),
    ]);
    expect(asked.filter((a) => a.startsWith("POST"))).toEqual([]);
    expect(await factLines()).toEqual(
      [
        '2026-10-26 store.impressions {"country":"us","sourceType":"App Store search"} 150',
        '2026-10-26 store.page_views {"country":"us","sourceType":"App Store search"} 40',
        '2026-10-27 store.active_devices {"country":"us","sourceType":"App Store search"} 25',
        '2026-10-27 store.deletions {"country":"us","sourceType":"App Store search"} 6',
        '2026-10-27 store.downloads {"country":"us","sourceType":"App Store search"} 20',
        '2026-10-27 store.impressions {"country":"au","sourceType":"App Store browse"} 55',
        '2026-10-27 store.proceeds {"country":"us","sourceType":"App Store search"} 91',
        '2026-10-27 store.redownloads {"country":"us","sourceType":"App Store search"} 3',
        '2026-10-27 store.sessions {"country":"us","sourceType":"App Store search"} 75',
        '2026-10-28 store.active_devices {"country":"au","sourceType":"App Store browse"} 9',
        '2026-10-28 store.campaign_downloads {"campaign":"spring-launch","country":"us"} 2',
        '2026-10-28 store.campaign_page_views {"campaign":"spring-launch","country":"gb"} 2',
        '2026-10-28 store.campaign_page_views {"campaign":"spring-launch","country":"us"} 9',
        '2026-10-28 store.deletions {"country":"au","sourceType":"App Store browse"} 5',
        '2026-10-28 store.downloads {"country":"gb","sourceType":"Web referrer"} 4',
        '2026-10-28 store.impressions {"country":"us","sourceType":"App Store search"} 90',
        '2026-10-28 store.page_views {"country":"br","sourceType":"Web referrer"} 7',
        '2026-10-28 store.page_views {"country":"us","sourceType":"App Store search"} 10',
        '2026-10-28 store.proceeds {"country":"au","sourceType":"Web referrer"} -7',
        '2026-10-28 store.sessions {"country":"au","sourceType":"App Store browse"} 25',
      ].sort(),
    );
    const sources = (await ledger.facts(connection.db, listed, window)).map((f) => f.source);
    expect(new Set(sources)).toEqual(new Set([SOURCE]));
  });

  it("writes the same rows when the same window runs again", async () => {
    const before = await factLines();
    asked.length = 0;
    const again = await importWindow();
    expect(again).toMatchObject({ status: "succeeded", rowsWritten: 20, error: null });
    expect(asked.filter((a) => a.startsWith("POST"))).toEqual([]);
    expect(await factLines()).toEqual(before);
  });

  it("never writes the key in a log line", () => {
    expect(logged.some((line) => line.includes("report read"))).toBe(true);
    const body = privateKey.split("\n")[1] ?? privateKey;
    for (const line of logged) expect(line).not.toContain(body);
  });
});
