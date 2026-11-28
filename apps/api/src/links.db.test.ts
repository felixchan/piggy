import type { ConnectionStore } from "@piggy/connections";
import { appStoreConnect } from "@piggy/connector-app-store-connect";
import { defineImporter, type LedgerRow } from "@piggy/core";
import { type Connection, connect, imports, projects } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { writeImport } from "@piggy/imports";
import { linkMetrics } from "@piggy/links";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;
let store: ConnectionStore;

beforeAll(async () => {
  connection = connect(await freshDatabase("api_links"));
  // Links never reach out: the test services' fetch throws, so a call here is a bug.
  const services = testServices(connection.db);
  store = services.connections;
  app = createApp(services);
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

type Link = { id: string; campaign: string; name: string; url: string; archivedAt: string | null };
type Listed = { links: Link[]; missing: string[] };
type Counted = {
  window: { from: string; until: string };
  counts: {
    campaign: string;
    pageViews: number | null;
    firstTimeDownloads: number | null;
    rate: { numerator: number; denominator: number; value: number | null } | null;
  }[];
};

const make = async (slug: string, channel: string, name: string) =>
  (await call<{ link: Link }>("POST", `/api/projects/${slug}/links`, { channel, name })).body.link;

describe("a project's links, through the api", () => {
  it("make a token from the channel and the name, unique across the project", async () => {
    await call("POST", "/api/projects", {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["au"] },
    });
    const made = await call<{ link: Link }>("POST", "/api/projects/tidewise/links", {
      channel: "city-page",
      name: "Sydney",
    });
    expect(made.status).toBe(201);
    expect(made.body.link.campaign).toBe("city-sydney");
    expect((await make("tidewise", "city-page", "Sydney")).campaign).toBe("city-sydney-2");
    const refused = await call<{ issues: { field: string }[] }>(
      "POST",
      "/api/projects/tidewise/links",
      {
        channel: "billboard",
        name: "Sydney",
      },
    );
    expect(refused.status).toBe(400);
    expect(refused.body.issues.map((i) => i.field)).toEqual(["channel"]);
  });

  it("before launch, show each URL without what is missing, and name it once", async () => {
    const listed = await call<Listed>("GET", "/api/projects/tidewise/links");
    expect(listed.body.missing).toEqual(["appId", "providerToken"]);
    expect(listed.body.links.map((l) => l.url)).toEqual([
      "https://apps.apple.com/app/apple-store/id?ct=city-sydney&mt=8",
      "https://apps.apple.com/app/apple-store/id?ct=city-sydney-2&mt=8",
    ]);
  });

  it("keep a link's token when it is renamed, and archive rather than delete", async () => {
    const [first, second] = (await call<Listed>("GET", "/api/projects/tidewise/links")).body.links;
    if (!first || !second) throw new Error("no links");
    const renamed = await call<{ link: Link }>(
      "PATCH",
      `/api/projects/tidewise/links/${first.id}`,
      {
        name: "Sydney, the CBD",
      },
    );
    expect(renamed.body.link).toMatchObject({ name: "Sydney, the CBD", campaign: "city-sydney" });
    expect((await call("PATCH", `/api/projects/tidewise/links/${first.id}`, {})).status).toBe(400);

    const archived = await call<{ link: Link }>(
      "DELETE",
      `/api/projects/tidewise/links/${second.id}`,
    );
    expect(archived.status).toBe(200);
    expect(archived.body.link.archivedAt).not.toBeNull();
    expect((await call("DELETE", `/api/projects/tidewise/links/${second.id}`)).status).toBe(404);
    expect(
      (await call<Listed>("GET", "/api/projects/tidewise/links")).body.links.map((l) => l.campaign),
    ).toEqual(["city-sydney"]);
    // Its token is never given again.
    expect((await make("tidewise", "city-page", "Sydney")).campaign).toBe("city-sydney-3");
  });

  it("are whole once the project has its App Store id and the connection its provider token", async () => {
    await call("PATCH", "/api/projects/tidewise", {
      context: { countries: ["au"], appStoreId: "6450000000" },
    });
    expect((await call<Listed>("GET", "/api/projects/tidewise/links")).body.missing).toEqual([
      "providerToken",
    ]);
    const project = await projects.bySlug(connection.db, "tidewise");
    await store.save(project?.id ?? "", "app-store-connect", {
      settings: {
        issuerId: "57246542-96fe-1a63-e053-0824d011072a",
        keyId: "2X9R4HXF34",
        providerToken: "118000000",
      },
    });
    const exported = await call<{
      links: { campaign: string; channel: string; name: string; url: string }[];
      missing: string[];
    }>("GET", "/api/projects/tidewise/links.json");
    expect(exported.status).toBe(200);
    expect(exported.body).toEqual({
      links: [
        {
          campaign: "city-sydney",
          channel: "city-page",
          name: "Sydney, the CBD",
          url: "https://apps.apple.com/app/apple-store/id6450000000?pt=118000000&ct=city-sydney&mt=8",
        },
        {
          campaign: "city-sydney-3",
          channel: "city-page",
          name: "Sydney",
          url: "https://apps.apple.com/app/apple-store/id6450000000?pt=118000000&ct=city-sydney-3&mt=8",
        },
      ],
      missing: [],
    });
  });

  it("count each link's page views and first-time downloads from the ledger's campaign facts", async () => {
    const project = await projects.bySlug(connection.db, "tidewise");
    if (!project) throw new Error("no project");
    await make("tidewise", "video", "UV myth 1");
    // App Store Connect's campaign split, written as an importer writes it.
    const fixture = defineImporter(appStoreConnect, {
      currencies: ["USD"],
      title: "Fixture",
      metrics: [...linkMetrics, "store.page_views"],
      events: [],
      ready: () => true,
      async *run() {},
    });
    const fact = (metric: string, day: string, dims: Record<string, string>, value: number) =>
      ({ kind: "fact", metric, day, dims, value }) as LedgerRow;
    const sydney = (country: string) => ({ campaign: "city-sydney", country });
    const rows = [
      fact("store.campaign_page_views", "2026-10-01", sydney("au"), 40),
      fact("store.campaign_page_views", "2026-10-02", sydney("au"), 26),
      fact("store.campaign_page_views", "2026-10-02", sydney("nz"), 6),
      fact("store.campaign_downloads", "2026-10-01", sydney("au"), 15),
      fact("store.campaign_downloads", "2026-10-02", sydney("au"), 9),
      // Outside the window asked for.
      fact("store.campaign_page_views", "2026-09-30", sydney("au"), 500),
      // A token no live link holds, and the store's total: neither is a link's.
      fact("store.campaign_page_views", "2026-10-01", { campaign: "city-perth" }, 70),
      fact("store.page_views", "2026-10-01", { country: "au" }, 900),
      fact("store.campaign_page_views", "2026-10-01", { campaign: "video-uv-myth-1" }, 8),
    ];
    const queued = await imports.create(connection.db, {
      projectId: project.id,
      source: "app-store-connect",
      window: { from: "2026-09-30", until: "2026-10-02" },
      trigger: "manual",
    });
    expect((await writeImport(connection.db, queued, fixture, rows)).status).toBe("succeeded");

    const counted = await call<Counted>(
      "GET",
      "/api/projects/tidewise/links/counts?from=2026-10-01&until=2026-10-02",
    );
    expect(counted.status).toBe(200);
    expect(counted.body).toEqual({
      window: { from: "2026-10-01", until: "2026-10-02" },
      counts: [
        {
          campaign: "city-sydney",
          pageViews: 72,
          firstTimeDownloads: 24,
          rate: { numerator: 24, denominator: 72, value: 1 / 3, tooFew: false },
        },
        { campaign: "city-sydney-3", pageViews: null, firstTimeDownloads: null, rate: null },
        { campaign: "video-uv-myth-1", pageViews: 8, firstTimeDownloads: null, rate: null },
      ],
    });
    expect(
      (await call("GET", "/api/projects/tidewise/links/counts?from=2026-10-02&until=2026-10-01"))
        .status,
    ).toBe(400);
  });

  it("answer 404 for a project or a link that isn't there", async () => {
    expect((await call("GET", "/api/projects/nowhere/links")).status).toBe(404);
    expect((await call("GET", "/api/projects/nowhere/links.json")).status).toBe(404);
    expect(
      (await call("PATCH", `/api/projects/tidewise/links/${crypto.randomUUID()}`, { name: "x" }))
        .status,
    ).toBe(404);
  });
});
