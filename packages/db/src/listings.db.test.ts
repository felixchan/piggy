import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Connection, connect } from "./client.ts";
import * as listings from "./listings.ts";
import * as projects from "./projects.ts";
import { listingVersion } from "./schema/index.ts";
import { freshDatabase } from "./testing.ts";

let connection: Connection;
let listingId: string;

beforeAll(async () => {
  connection = connect(await freshDatabase("listings"));
  const tidewise = await projects.create(connection.db, {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  });
  listingId = (
    await listings.create(connection.db, {
      projectId: tidewise.id,
      locale: "en-US",
      countries: ["us"],
    })
  ).id;
});
afterAll(() => connection?.close());

const fields = (name: string) => ({ name, subtitle: "Know when to wear sunscreen" });

describe("a listing's versions", () => {
  it("are numbered as saved, and read newest first", async () => {
    const first = await listings.addVersion(connection.db, listingId, {
      fields: fields("Tidewise: UV Index for Aging"),
      note: "draft from the lean",
    });
    const second = await listings.addVersion(connection.db, listingId, {
      fields: fields("Tidewise: UV Index & Sunscreen"),
      note: "",
    });
    expect([first.number, second.number, first.state]).toEqual([1, 2, "draft"]);
    expect((await listings.versions(connection.db, listingId)).map((v) => v.number)).toEqual([
      2, 1,
    ]);
  });

  it("are never changed: a state moves, the fields, note and time stay as saved", async () => {
    const [, saved] = await listings.versions(connection.db, listingId);
    if (!saved) throw new Error("no version");
    await listings.setState(connection.db, listingId, saved.id, "submitted");
    await listings.setState(connection.db, listingId, saved.id, "live");
    await listings.addVersion(connection.db, listingId, {
      fields: fields("Tidewise"),
      note: "a third",
    });
    const after = await listings.version(connection.db, listingId, saved.id);
    expect(after).toEqual({ ...saved, state: "live" });
  });

  it("have at most one live: marking another live retires the one that was", async () => {
    const [third, second, first] = await listings.versions(connection.db, listingId);
    if (!first || !second || !third) throw new Error("no versions");
    expect(second.state).toBe("draft");
    expect(first.state).toBe("live");
    await listings.setState(connection.db, listingId, third.id, "live");
    const states = (await listings.versions(connection.db, listingId)).map((v) => v.state);
    expect(states).toEqual(["live", "draft", "retired"]);
    // Past the queries, the database itself refuses a second.
    await expect(
      connection.db
        .update(listingVersion)
        .set({ state: "live" })
        .where(eq(listingVersion.id, second.id)),
    ).rejects.toMatchObject({ cause: { constraint: "listing_version_one_live_idx" } });
  });

  it("belong to one localization of a project, once", async () => {
    const [listing] = await listings.list(connection.db, (await projectId()) ?? "");
    await expect(
      listings.create(connection.db, {
        projectId: listing?.projectId ?? "",
        locale: "en-US",
        countries: [],
      }),
    ).rejects.toMatchObject({ cause: { constraint: "listing_project_locale_key" } });
  });
});

const projectId = async () => (await projects.bySlug(connection.db, "tidewise"))?.id;
