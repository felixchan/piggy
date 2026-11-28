import { eachDay } from "@piggy/core";
import { type Connection, connect, imports, ledger } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;
let projectId: string;

const call = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

beforeAll(async () => {
  connection = connect(await freshDatabase("api_changes"));
  app = createApp(testServices(connection.db));
  const made = await call<{ project: { id: string } }>("POST", "/api/projects", {
    slug: "tidewise",
    name: "Tidewise",
    hue: "sky",
    context: { countries: ["us"] },
  });
  projectId = made.body.project.id;
  // Ten page views a day; two downloads a day before Oct 15, four from Oct 17.
  const written = await imports.create(connection.db, {
    projectId,
    source: "app-store-connect",
    window: { from: "2026-10-01", until: "2026-10-30" },
    trigger: "manual",
  });
  await ledger.writeBatch(
    connection.db,
    { projectId, source: "app-store-connect", importId: written.id },
    eachDay("2026-10-01", "2026-10-30").flatMap((day) => [
      { kind: "fact" as const, metric: "store.page_views" as const, day, dims: {}, value: 10 },
      {
        kind: "fact" as const,
        metric: "store.downloads" as const,
        day,
        dims: {},
        value: day < "2026-10-15" ? 2 : 4,
      },
    ]),
  );
});
afterAll(() => connection?.close());

type Listed = {
  changes: {
    id: string;
    day: string;
    kind: string;
    title: string;
    ref: string | null;
    experiments: {
      id: string;
      question: string;
      result: {
        verdict: string;
        before: { rate: { numerator: number; denominator: number } };
        after: { rate: { numerator: number; denominator: number }; daysWithData: number };
        interval: { low: number; high: number };
        others: { title: string; during: string }[];
        caveat: string;
      };
    }[];
  }[];
  filters: Record<string, string[]>;
};

const base = "/api/projects/tidewise";

describe("a project's changes, through the api", () => {
  let changeId: string;
  let experimentId: string;

  it("adds a change by hand, and lists them newest first", async () => {
    const added = await call<{ change: { id: string } }>("POST", `${base}/changes`, {
      day: "2026-10-15",
      kind: "listing",
      title: "New screenshots",
    });
    expect(added.status).toBe(201);
    changeId = added.body.change.id;
    await call("POST", `${base}/changes`, { day: "2026-10-05", kind: "post", title: "A video" });
    const listed = await call<Listed>("GET", `${base}/changes`);
    expect(listed.body.changes.map((c) => [c.day, c.title, c.ref])).toEqual([
      ["2026-10-15", "New screenshots", null],
      ["2026-10-05", "A video", null],
    ]);
    expect(listed.body.filters.downloads).toEqual(["country", "sourceType", "campaign"]);
    expect(
      (await call("POST", `${base}/changes`, { day: "2026-10-15", kind: "launch" })).status,
    ).toBe(400);
  });

  it("asks a question of it, and answers from the ledger, the other change named", async () => {
    const asked = await call<{ experiment: { id: string; days: number; settle: number } }>(
      "POST",
      `${base}/changes/${changeId}/experiments`,
      {
        question: "Do the new screenshots turn more page views into downloads?",
        rate: "downloads",
      },
    );
    expect(asked.status).toBe(201);
    expect(asked.body.experiment).toMatchObject({ days: 14, settle: 2 });
    experimentId = asked.body.experiment.id;

    const [change] = (await call<Listed>("GET", `${base}/changes`)).body.changes;
    const result = change?.experiments[0]?.result;
    expect(result).toMatchObject({
      verdict: "higher",
      before: { rate: { numerator: 28, denominator: 140 } },
      after: { rate: { numerator: 56, denominator: 140 }, daysWithData: 14 },
      others: [{ title: "A video", during: "before" }],
    });
    expect(result?.interval.low).toBeCloseTo(0.093, 3);
    expect(result?.caveat).toMatch(/^Before and after isn't a controlled test/);
  });

  it("refuses a filter the rate can't be read by, and a change of another project", async () => {
    const refused = await call<{ issues: { field: string }[] }>(
      "POST",
      `${base}/changes/${changeId}/experiments`,
      {
        question: "In Sydney?",
        rate: "page_views",
        filter: { dim: "campaign", value: "city-sydney" },
      },
    );
    expect(refused.status).toBe(400);
    expect(refused.body.issues[0]?.field).toBe("filter.dim");
    await call("POST", "/api/projects", {
      slug: "driftwood",
      name: "Driftwood",
      hue: "amber",
      context: {},
    });
    const elsewhere = await call(
      "POST",
      `/api/projects/driftwood/changes/${changeId}/experiments`,
      {
        question: "?",
        rate: "downloads",
      },
    );
    expect(elsewhere.status).toBe(404);
  });

  it("refuses to remove a change while an experiment points at it", async () => {
    const refused = await call<{ error: string }>("DELETE", `${base}/changes/${changeId}`);
    expect(refused).toEqual({
      status: 409,
      body: { error: "refused", reason: "Remove its experiments first." },
    });
    expect((await call("DELETE", `${base}/experiments/${experimentId}`)).status).toBe(200);
    expect((await call("DELETE", `${base}/changes/${changeId}`)).status).toBe(200);
    expect((await call("DELETE", `${base}/changes/${changeId}`)).status).toBe(404);
  });

  it("records a listing version marked live as a change, pointing at it", async () => {
    await call("POST", `${base}/listings`, { locale: "en-US" });
    const saved = await call<{ version: { id: string } }>(
      "POST",
      `${base}/listings/en-US/versions`,
      {
        fields: { name: "Tidewise" },
        note: "the first",
      },
    );
    const versionId = saved.body.version.id;
    await call("PATCH", `${base}/listings/en-US/versions/${versionId}`, { state: "live" });
    await call("PATCH", `${base}/listings/en-US/versions/${versionId}`, { state: "live" });
    const listing = (await call<Listed>("GET", `${base}/changes`)).body.changes.filter(
      (c) => c.kind === "listing",
    );
    expect(listing).toMatchObject([{ title: "Listing en-US: version 1 live", ref: versionId }]);
  });
});
