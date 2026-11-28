import type { LinkChannel } from "@piggy/links";
import { campaignToken } from "@piggy/links";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Connection, connect } from "./client.ts";
import * as links from "./links.ts";
import * as projects from "./projects.ts";
import { link } from "./schema/index.ts";
import { freshDatabase } from "./testing.ts";

let connection: Connection;
let driftwood: string;
let tidewise: string;

const project = async (slug: string) =>
  (
    await projects.create(connection.db, {
      slug,
      name: slug,
      hue: "amber",
      context: { countries: ["au"], competitors: [], terms: [] },
    })
  ).id;

beforeAll(async () => {
  connection = connect(await freshDatabase("links"));
  driftwood = await project("driftwood");
  tidewise = await project("tidewise");
});
afterAll(() => connection?.close());

const make = (projectId: string, channel: LinkChannel, name: string) =>
  links.create(connection.db, { projectId, channel, name, note: "" }, (taken) =>
    campaignToken(channel, name, taken),
  );

describe("a project's links", () => {
  it("each get a token unique across the project, and another project has its own", async () => {
    const first = await make(driftwood, "city-page", "Sydney");
    const second = await make(driftwood, "city-page", "Sydney");
    const elsewhere = await make(tidewise, "city-page", "Sydney");
    expect([first.campaign, second.campaign, elsewhere.campaign]).toEqual([
      "city-sydney",
      "city-sydney-2",
      "city-sydney",
    ]);
  });

  it("never give an archived link's token again, and list only the live ones", async () => {
    const [, second] = await links.list(connection.db, driftwood);
    if (!second) throw new Error("no second link");
    const archived = await links.archive(connection.db, driftwood, second.id);
    expect(archived?.archivedAt).toBeInstanceOf(Date);
    expect(await links.get(connection.db, driftwood, second.id)).toBeUndefined();
    expect(await links.archive(connection.db, driftwood, second.id)).toBeUndefined();

    const third = await make(driftwood, "city-page", "Sydney");
    expect(third.campaign).toBe("city-sydney-3");
    expect((await links.list(connection.db, driftwood)).map((l) => l.campaign)).toEqual([
      "city-sydney",
      "city-sydney-3",
    ]);
  });

  it("keep their token when renamed", async () => {
    const made = await make(driftwood, "video", "UV myth 1");
    const renamed = await links.update(connection.db, driftwood, made.id, {
      name: "Why the UV index lies",
      note: "the end card",
    });
    expect(renamed).toMatchObject({
      name: "Why the UV index lies",
      note: "the end card",
      campaign: "video-uv-myth-1",
      channel: "video",
    });
    // Another project can't reach it.
    expect(await links.update(connection.db, tidewise, made.id, { name: "x" })).toBeUndefined();
  });

  it("made at once, still choose different tokens", async () => {
    const made = await Promise.all(
      Array.from({ length: 5 }, () => make(driftwood, "post", "Launch day")),
    );
    expect(new Set(made.map((l) => l.campaign)).size).toBe(5);
  });

  it("are held to the token's rule by the database itself", async () => {
    const row = { projectId: driftwood, channel: "other" as const, name: "x", note: "" };
    await expect(
      connection.db.insert(link).values({ ...row, campaign: "city-sydney" }),
    ).rejects.toMatchObject({ cause: { constraint: "link_project_campaign_key" } });
    for (const campaign of ["City-Sydney", "a".repeat(31), "a--b"]) {
      await expect(
        connection.db.insert(link).values({ ...row, campaign }),
        campaign,
      ).rejects.toMatchObject({ cause: { constraint: "link_campaign_token" } });
    }
  });
});
