import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as changes from "./changes.ts";
import { type Connection, connect } from "./client.ts";
import * as listings from "./listings.ts";
import * as projects from "./projects.ts";
import { freshDatabase } from "./testing.ts";

let connection: Connection;
let tidewiseId: string;
let otherId: string;

const project = (slug: string) =>
  projects.create(connection.db, {
    slug,
    name: slug,
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  });

beforeAll(async () => {
  connection = connect(await freshDatabase("changes"));
  tidewiseId = (await project("tidewise")).id;
  otherId = (await project("other")).id;
});
afterAll(() => connection?.close());

const question = {
  question: "More downloads?",
  rate: "downloads",
  days: 14,
  settle: 2,
  filter: null,
} as const;

describe("a listing version going live", () => {
  it("records one listing change, pointing at the version, in the same transaction", async () => {
    const { db } = connection;
    const listing = await listings.create(db, {
      projectId: tidewiseId,
      locale: "en-US",
      countries: ["us"],
    });
    const first = await listings.addVersion(db, listing.id, {
      fields: { name: "Tidewise" },
      note: "the lean",
    });
    const second = await listings.addVersion(db, listing.id, {
      fields: { name: "Tidewise UV" },
      note: "",
    });

    // A draft submitted records nothing; live records the change, on its day.
    await listings.setState(db, listing.id, first.id, "submitted");
    expect(await changes.list(db, tidewiseId)).toEqual([]);
    const at = new Date("2026-10-20T15:00:00Z");
    await listings.setState(db, listing.id, first.id, "live", at);
    expect(await changes.list(db, tidewiseId)).toMatchObject([
      {
        day: "2026-10-20",
        kind: "listing",
        title: "Listing en-US: version 1 live",
        note: "the lean",
        ref: first.id,
      },
    ]);

    // Marked live again: it already was, so nothing more.
    await listings.setState(db, listing.id, first.id, "live");
    expect(await changes.list(db, tidewiseId)).toHaveLength(1);

    // If the change can't be recorded, the version doesn't go live either.
    await expect(
      listings.setState(db, listing.id, second.id, "live", new Date(Number.NaN)),
    ).rejects.toThrow();
    const states = (await listings.versions(db, listing.id)).map((v) => [v.number, v.state]);
    expect(states).toEqual([
      [2, "draft"],
      [1, "live"],
    ]);
    expect(await changes.list(db, tidewiseId)).toHaveLength(1);

    // Another version live: a second change, and the first version retired.
    await listings.setState(db, listing.id, second.id, "live", new Date("2026-10-27T09:00:00Z"));
    expect((await changes.list(db, tidewiseId)).map((c) => [c.day, c.ref])).toEqual([
      ["2026-10-27", second.id],
      ["2026-10-20", first.id],
    ]);
  });
});

describe("an experiment", () => {
  it("points at its change, which can't be removed while it does", async () => {
    const { db } = connection;
    const change = await changes.create(db, tidewiseId, {
      day: "2026-10-01",
      kind: "price",
      title: "Annual plan $34.99",
      note: "",
    });
    const asked = await changes.addExperiment(db, tidewiseId, change.id, question);
    expect(asked).toMatchObject({
      changeId: change.id,
      rate: "downloads",
      days: 14,
      settle: 2,
      filter: null,
    });

    expect(await changes.remove(db, tidewiseId, change.id)).toEqual({ refused: "experiments" });
    expect(await changes.get(db, tidewiseId, change.id)).toBeDefined();

    // Once its experiment is gone, the change goes too.
    expect((await changes.removeExperiment(db, tidewiseId, asked.id))?.id).toBe(asked.id);
    expect(await changes.remove(db, tidewiseId, change.id)).toMatchObject({
      removed: { id: change.id },
    });
    expect(await changes.remove(db, tidewiseId, change.id)).toEqual({ missing: true });
  });

  it("asks only of a change of its own project", async () => {
    const { db } = connection;
    const change = await changes.create(db, tidewiseId, {
      day: "2026-10-02",
      kind: "post",
      title: "A video",
      note: "",
    });
    await expect(changes.addExperiment(db, otherId, change.id, question)).rejects.toMatchObject({
      cause: { constraint: "experiment_change_fk" },
    });
    // Another project's change is out of reach to remove.
    expect(await changes.remove(db, otherId, change.id)).toEqual({ missing: true });
  });

  it("keeps its filter, one dimension's value", async () => {
    const { db } = connection;
    const change = await changes.create(db, tidewiseId, {
      day: "2026-10-03",
      kind: "campaign",
      title: "Sydney",
      note: "",
    });
    const asked = await changes.addExperiment(db, tidewiseId, change.id, {
      ...question,
      filter: { dim: "campaign", value: "city-sydney" },
    });
    expect(
      (await changes.experiments(db, tidewiseId)).find((e) => e.id === asked.id)?.filter,
    ).toEqual({
      dim: "campaign",
      value: "city-sydney",
    });
  });
});
