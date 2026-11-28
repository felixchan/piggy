import { type Connection, connect } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  connection = connect(await freshDatabase("api_moments"));
  // Moments never reach out: the test services' fetch throws, so a call here is a bug.
  app = createApp(testServices(connection.db));
  await app.request("/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au", "nz"], momentTags: ["sun", "skin", "health"] },
    }),
  });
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

type Gathered = { name: string; kind: string; date: string; countries: string[]; postBy: string };
type Page = { from: string; until: string; moments: Gathered[]; dates: { id: string }[] };

const firstUvDay = {
  name: "First UV-season day, Sydney",
  countries: ["au"],
  date: "2026-11-20",
  leadDays: 10,
};

describe("a project's moments, through the api", () => {
  it("are its countries' moments over 120 days, gathered, on its subjects", async () => {
    const page = await call<Page>("GET", "/api/projects/tidewise/moments?from=2026-11-01");
    expect(page.status).toBe(200);
    expect([page.body.from, page.body.until]).toEqual(["2026-11-01", "2027-02-28"]);
    expect(page.body.moments.find((m) => m.name === "Christmas Day")?.countries).toEqual([
      "au",
      "nz",
      "us",
    ]);
    expect(
      page.body.moments.find((m) => m.name === "National Skin Cancer Action Week"),
    ).toMatchObject({ date: "2026-11-15", postBy: "2026-10-16", countries: ["au"] });
    expect(page.body.dates).toEqual([]);
  });

  it("take its own dates, which join the calendar and can be removed", async () => {
    const made = await call<{ moment: { id: string; leadDays: number } }>(
      "POST",
      "/api/projects/tidewise/moments",
      firstUvDay,
    );
    expect(made.status).toBe(201);
    const page = await call<Page>("GET", "/api/projects/tidewise/moments?from=2026-11-01");
    expect(page.body.dates.map((d) => d.id)).toEqual([made.body.moment.id]);
    expect(page.body.moments.find((m) => m.kind === "project")).toMatchObject({
      name: firstUvDay.name,
      postBy: "2026-11-10",
    });

    const removed = await call("DELETE", `/api/projects/tidewise/moments/${made.body.moment.id}`);
    expect(removed.status).toBe(200);
    const again = await call("DELETE", `/api/projects/tidewise/moments/${made.body.moment.id}`);
    expect(again.status).toBe(404);
  });

  it("refuse a date that ends before it begins, naming the field", async () => {
    const refused = await call<{ issues: { field: string }[] }>(
      "POST",
      "/api/projects/tidewise/moments",
      { ...firstUvDay, until: "2026-11-19" },
    );
    expect(refused.status).toBe(400);
    expect(refused.body.issues.map((issue) => issue.field)).toEqual(["until"]);
  });

  it("export as an .ics file, narrowed as the page is", async () => {
    const response = await app.request(
      "/api/projects/tidewise/moments.ics?from=2026-11-01&country=au&kind=awareness",
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="tidewise-moments.ics"',
    );
    const text = await response.text();
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(text).toContain("SUMMARY:National Skin Cancer Action Week (au)");
    expect(text).toContain("SUMMARY:Post by: National Skin Cancer Action Week (au)");
  });

  it("answer 404 for a project that is not there", async () => {
    expect((await call("GET", "/api/projects/nope/moments")).status).toBe(404);
  });
});
