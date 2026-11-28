import { generateKeyPairSync, randomBytes } from "node:crypto";
import { connectionStore } from "@piggy/connections";
import { TOKEN_URL } from "@piggy/connector-search-console";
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
import { queryUrl, RECORDED_SITE, RECORDED_WINDOW } from "@piggy/importer-search-console";
import { importers } from "@piggy/importers";
import { importService } from "@piggy/imports";
import { keyringOf } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startWorker } from "./worker.ts";

const SOURCE = "search-console";
const keyring = keyringOf(randomBytes(32).toString("base64"));
const privateKey = generateKeyPairSync("rsa", { modulusLength: 2048 })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const serviceAccount = JSON.stringify({
  type: "service_account",
  project_id: "piggy-test",
  private_key_id: "0123456789abcdef0123456789abcdef01234567",
  private_key: privateKey,
  client_email: "piggy@piggy-test.iam.gserviceaccount.com",
});
const window = RECORDED_WINDOW;

let connection: Connection;
let producer: Queue;
let worker: Awaited<ReturnType<typeof startWorker>>;
let tidewise: string;
const logged: string[] = [];
/** Every request the importer made, as `METHOD url startRow`. */
const asked: string[] = [];
/** Whether Google has since dropped São Paulo's row of the 27th, under its privacy threshold. */
let dropped = false;

const isTotals = (body: { dimensions?: string[] }) => body.dimensions?.[1] === "page";

beforeAll(async () => {
  const url = await freshDatabase("worker_gsc");
  connection = connect(url);
  producer = await openQueue(url, "producer", "America/Chicago");
  tidewise = (
    await projects.create(connection.db, {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au", "nz"], competitors: [], terms: [] },
    })
  ).id;
  await connectionStore({ db: connection.db, keyring }).save(tidewise, SOURCE, {
    settings: { siteUrl: RECORDED_SITE },
    secret: { serviceAccount },
  });
  // As if its check had passed.
  await connections.record(connection.db, tidewise, SOURCE, { status: "ok", error: null });
  // The production list of importers, and their recordings: nothing of the test's own.
  worker = await startWorker({
    zone: "America/Chicago",
    databaseUrl: url,
    fetch: "fixtures",
    log: (message, data) => logged.push(JSON.stringify({ message, ...data })),
    keyring,
    wrapFetch: (fetch) => async (input, init) => {
      const request = new Request(input, init);
      const text = await request.clone().text();
      const body = request.url === TOKEN_URL || text === "" ? {} : JSON.parse(text);
      asked.push(`${request.method} ${request.url} ${body.startRow ?? ""}`.trim());
      if (!dropped || !isTotals(body)) return fetch(input, init);
      // The totals' second page without São Paulo, and so the end one row sooner.
      if (body.startRow === 5) return Response.json({ responseAggregationType: "byPage" });
      const recorded = await fetch(input, init);
      if (body.startRow !== 3) return recorded;
      const reply = (await recorded.json()) as { rows: { keys: string[] }[] };
      return Response.json({ ...reply, rows: reply.rows.filter((row) => row.keys[2] !== "bra") });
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

const importWindow = async () => {
  const queued = await enqueueImport(connection.db, producer, {
    projectId: tidewise,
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
  (await ledger.facts(connection.db, tidewise, window))
    .map((f) => `${f.day} ${f.metric} ${canonicalJson(f.dims)} ${f.value}`)
    .sort();

const sydney = "https://example.com/cities/sydney";
const saoPaulo = "https://example.com/cities/sao-paulo";

/** Every fact of the recorded replies, worked out by hand from the fixtures. */
const expected = [
  `2026-10-26 web.impressions {"country":"au","page":"${sydney}"} 120`,
  `2026-10-26 web.clicks {"country":"au","page":"${sydney}"} 3`,
  `2026-10-26 web.position {"country":"au","page":"${sydney}"} 8.5`,
  `2026-10-26 web.impressions {"country":"us","page":"${sydney}"} 40`,
  `2026-10-26 web.clicks {"country":"us","page":"${sydney}"} 1`,
  `2026-10-26 web.position {"country":"us","page":"${sydney}"} 12`,
  '2026-10-26 web.impressions {"country":"us","page":"https://example.com/"} 30',
  '2026-10-26 web.clicks {"country":"us","page":"https://example.com/"} 4',
  '2026-10-26 web.position {"country":"us","page":"https://example.com/"} 3.2',
  `2026-10-27 web.impressions {"country":"au","page":"${sydney}"} 80`,
  `2026-10-27 web.clicks {"country":"au","page":"${sydney}"} 5`,
  `2026-10-27 web.position {"country":"au","page":"${sydney}"} 6`,
  '2026-10-27 web.impressions {"country":"nz","page":"https://example.com/cities/auckland"} 15',
  '2026-10-27 web.clicks {"country":"nz","page":"https://example.com/cities/auckland"} 0',
  '2026-10-27 web.position {"country":"nz","page":"https://example.com/cities/auckland"} 21.4',
  `2026-10-27 web.impressions {"country":"bra","page":"${saoPaulo}"} 9`,
  `2026-10-27 web.clicks {"country":"bra","page":"${saoPaulo}"} 1`,
  `2026-10-27 web.position {"country":"bra","page":"${saoPaulo}"} 14`,
  '2026-10-26 web.query_impressions {"country":"au","query":"uv index sydney"} 70',
  '2026-10-26 web.query_clicks {"country":"au","query":"uv index sydney"} 2',
  '2026-10-26 web.query_position {"country":"au","query":"uv index sydney"} 7',
  '2026-10-26 web.query_impressions {"country":"us","query":"sunscreen reminder"} 25',
  '2026-10-26 web.query_clicks {"country":"us","query":"sunscreen reminder"} 1',
  '2026-10-26 web.query_position {"country":"us","query":"sunscreen reminder"} 11',
  '2026-10-27 web.query_impressions {"country":"au","query":"uv index sydney"} 30',
  '2026-10-27 web.query_clicks {"country":"au","query":"uv index sydney"} 3',
  '2026-10-27 web.query_position {"country":"au","query":"uv index sydney"} 3',
].sort();

describe("Search Console's importer, through the real worker on PIGGY_FETCH=fixtures", () => {
  it("is ready and scheduled once its property is named and its check passed", async () => {
    const service = importService({
      db: connection.db,
      queue: producer,
      importers,
      zone: "America/Chicago",
    });
    const [row] = (await service.list(tidewise)).filter((r) => r.source === SOURCE);
    expect(row).toMatchObject({ importer: true, runnable: true, scheduled: true });
    expect(await producer.importScheduleOf({ projectId: tidewise, source: SOURCE })).toEqual({
      cron: "30 6 * * *",
      timezone: "America/Chicago",
    });
  });

  it("lands two pages of totals and one of queries as facts", async () => {
    const done = await importWindow();
    expect(done).toMatchObject({ status: "succeeded", rowsWritten: 27, error: null });
    const query = queryUrl(RECORDED_SITE);
    expect(asked).toEqual([
      `POST ${TOKEN_URL}`,
      `POST ${query} 0`,
      `POST ${query} 3`,
      `POST ${query} 6`,
      `POST ${query} 0`,
      `POST ${query} 3`,
    ]);
    expect(await factLines()).toEqual(expected);
    const sources = (await ledger.facts(connection.db, tidewise, window)).map((f) => f.source);
    expect(new Set(sources)).toEqual(new Set([SOURCE]));
  });

  it("writes the same rows when the same window runs again", async () => {
    const again = await importWindow();
    expect(again).toMatchObject({ status: "succeeded", rowsWritten: 27, error: null });
    expect(await factLines()).toEqual(expected);
  });

  it("removes a row Google has since dropped, and keeps the rest of its day", async () => {
    dropped = true;
    const done = await importWindow();
    expect(done).toMatchObject({ status: "succeeded", rowsWritten: 24, error: null });
    expect(await factLines()).toEqual(expected.filter((line) => !line.includes(saoPaulo)));
  });

  it("never writes the key in a log line", () => {
    expect(logged.some((line) => line.includes("query read"))).toBe(true);
    const body = privateKey.split("\n")[1] ?? privateKey;
    for (const line of logged) expect(line).not.toContain(body);
  });
});
