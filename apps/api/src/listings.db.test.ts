import { inputKey } from "@piggy/core";
import { type Connection, connect, runs } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  connection = connect(await freshDatabase("listings"));
  // The listing never reaches out: the test services' fetch throws, so a call here is a bug.
  app = createApp(testServices(connection.db));
});

afterAll(() => connection?.close());

const call = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const type = response.headers.get("content-type") ?? "";
  return {
    status: response.status,
    type,
    body: (type.startsWith("application/json") ? JSON.parse(text) : text) as T,
  };
};

type Version = { id: string; number: number; state: string; note: string; fields: unknown };
type Listing = {
  listing: { locale: string; countries: string[] };
  versions: Version[];
  demand: { terms: string[]; rows: { term: string; country: string; store: { kind: string } }[] };
};

const seedFields = {
  name: "Tidewise: UV Index for Aging",
  subtitle: "Know when to wear sunscreen",
  keywords: "widget,reminder,timer,sun,skin,spf,sunburn,tanning,forecast",
};

describe("a project's listings, on a database", () => {
  let first: Version;

  it("makes a localization, scored in its own region until others are ticked", async () => {
    await call("POST", "/api/projects", {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au"], terms: ["uv index", "sunscreen"] },
    });
    const made = await call<{ listing: { countries: string[] } }>(
      "POST",
      "/api/projects/tidewise/listings",
      { locale: "en-US" },
    );
    expect(made.status).toBe(201);
    expect(made.body.listing.countries).toEqual(["us"]);
    expect(
      (await call("POST", "/api/projects/tidewise/listings", { locale: "en-US" })).status,
    ).toBe(409);
    expect(
      (await call("POST", "/api/projects/tidewise/listings", { locale: "english" })).status,
    ).toBe(400);
    const ticked = await call<{ listing: { countries: string[] } }>(
      "PATCH",
      "/api/projects/tidewise/listings/en-US",
      { countries: ["us", "gb"] },
    );
    expect(ticked.body.listing.countries).toEqual(["us", "gb"]);
  });

  it("saves versions, never edits one, and gives them newest first with the board's demand", async () => {
    // One store suggestion run for "uv index" in the US, which the score reads beside the term.
    const input = { term: "uv index", country: "us", expand: false };
    const [run] = await runs.insert(connection.db, [
      {
        toolId: "appstore-suggestions",
        toolVersion: 1,
        input,
        inputKey: await inputKey({ id: "appstore-suggestions", version: 1 }, input),
        trigger: "manual",
      },
    ]);
    await runs.succeed(connection.db, run?.id ?? "", {
      term: "uv index",
      country: "us",
      fetchedAt: new Date().toISOString(),
      queries: [{ query: "uv index", suggestions: [{ position: 1, term: "uv index" }] }],
    });

    const saved = await call<{ version: Version }>(
      "POST",
      "/api/projects/tidewise/listings/en-US/versions",
      { fields: seedFields, note: "draft from the lean" },
    );
    expect(saved.status).toBe(201);
    first = saved.body.version;
    expect(first).toMatchObject({ number: 1, state: "draft" });
    // The field table fills what was left out.
    expect(first.fields).toMatchObject({ description: "", screenshotCaptions: [] });
    const refused = await call("POST", "/api/projects/tidewise/listings/en-US/versions", {
      fields: { ...seedFields, screenshotCaptions: ["two\nlines"] },
    });
    expect(refused.status).toBe(400);

    await call("POST", "/api/projects/tidewise/listings/en-US/versions", {
      fields: { ...seedFields, keywords: "widget,reminder" },
    });
    // No route edits a version: a change is a new one.
    expect(
      (await call("PUT", `/api/projects/tidewise/listings/en-US/versions/${first.id}`)).status,
    ).toBe(404);
    expect(
      (
        await call("PATCH", `/api/projects/tidewise/listings/en-US/versions/${first.id}`, {
          state: "submitted",
          fields: { name: "changed" },
        })
      ).status,
    ).toBe(200);

    const listing = await call<Listing>("GET", "/api/projects/tidewise/listings/en-US");
    expect(listing.body.versions.map((v) => [v.number, v.state])).toEqual([
      [2, "draft"],
      [1, "submitted"],
    ]);
    expect(listing.body.versions[1]?.fields).toEqual(first.fields);
    expect(listing.body.demand.terms).toEqual(["uv index", "sunscreen"]);
    expect(listing.body.demand.rows.map((r) => [r.term, r.country, r.store.kind])).toEqual([
      ["uv index", "us", "run"],
      ["uv index", "gb", "not run"],
      ["sunscreen", "us", "not run"],
      ["sunscreen", "gb", "not run"],
    ]);
  });

  it("keeps at most one live: marking another live retires it", async () => {
    const listing = await call<Listing>("GET", "/api/projects/tidewise/listings/en-US");
    const [second] = listing.body.versions;
    const at = (id: string) => `/api/projects/tidewise/listings/en-US/versions/${id}`;
    await call("PATCH", at(first.id), { state: "live" });
    await call("PATCH", at(second?.id ?? ""), { state: "live" });
    const after = await call<Listing>("GET", "/api/projects/tidewise/listings/en-US");
    expect(after.body.versions.map((v) => v.state)).toEqual(["live", "retired"]);
  });

  it("exports a version as plain text, in App Store Connect's order", async () => {
    const exported = await call<string>(
      "GET",
      `/api/projects/tidewise/listings/en-US/versions/${first.id}/export`,
    );
    expect(exported.type).toMatch(/^text\/plain/);
    const order = [
      "Name",
      "Subtitle",
      "Promotional Text",
      "Description",
      "Keywords",
      "What's New in This Version",
      "Screenshot captions",
    ];
    const lines = exported.body.split("\n");
    const at = order.map((heading) => lines.indexOf(heading));
    expect(at.every((line) => line >= 0)).toBe(true);
    expect(at).toEqual(at.toSorted((a, b) => a - b));
    expect(exported.body).toContain(
      "Keywords\nwidget,reminder,timer,sun,skin,spf,sunburn,tanning,forecast\n",
    );
  });

  it("answers 404 for a project, a listing or a version that does not exist", async () => {
    expect((await call("GET", "/api/projects/nope/listings")).status).toBe(404);
    expect((await call("GET", "/api/projects/tidewise/listings/en-GB")).status).toBe(404);
    const missing = "00000000-0000-4000-8000-000000000000";
    expect(
      (await call("GET", `/api/projects/tidewise/listings/en-US/versions/${missing}/export`))
        .status,
    ).toBe(404);
    expect(
      (
        await call("PATCH", `/api/projects/tidewise/listings/en-US/versions/${missing}`, {
          state: "live",
        })
      ).status,
    ).toBe(404);
  });
});
