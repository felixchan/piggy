import { NewMoment } from "@piggy/tool-moments";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Connection, connect } from "./client.ts";
import * as moments from "./moments.ts";
import * as projects from "./projects.ts";
import { moment } from "./schema/index.ts";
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
  connection = connect(await freshDatabase("moments"));
  driftwood = await project("driftwood");
  tidewise = await project("tidewise");
});
afterAll(() => connection?.close());

const add = (projectId: string, values: Record<string, unknown>) =>
  moments.create(connection.db, projectId, NewMoment.parse(values));

describe("a project's own dates", () => {
  it("are kept as given and listed in order of date, each project its own", async () => {
    const later = await add(driftwood, {
      name: "First UV-season day, Melbourne",
      countries: ["au"],
      date: "2026-11-28",
      leadDays: 10,
    });
    const sooner = await add(driftwood, {
      name: "Summer school holidays",
      countries: ["au", "nz"],
      date: "2026-11-20",
      until: "2027-01-27",
      note: "for the parents",
    });
    await add(tidewise, { name: "Elsewhere", countries: ["au"], date: "2026-11-01" });

    expect(sooner).toMatchObject({
      countries: ["au", "nz"],
      date: "2026-11-20",
      until: "2027-01-27",
      leadDays: 14,
      note: "for the parents",
    });
    expect(later.until).toBeNull();
    expect((await moments.list(connection.db, driftwood)).map((m) => m.id)).toEqual([
      sooner.id,
      later.id,
    ]);
  });

  it("are removed one at a time, and never from another project", async () => {
    const [first] = await moments.list(connection.db, driftwood);
    if (!first) throw new Error("no date");
    expect(await moments.remove(connection.db, tidewise, first.id)).toBeUndefined();
    expect((await moments.remove(connection.db, driftwood, first.id))?.id).toBe(first.id);
    expect(await moments.list(connection.db, driftwood)).toHaveLength(1);
  });

  it("are held to their rules by the database itself", async () => {
    const row = { projectId: driftwood, name: "x", countries: ["au" as const], date: "2026-11-20" };
    const refusals: [typeof moment.$inferInsert, string][] = [
      [{ ...row, until: "2026-11-19", leadDays: 7 }, "moment_until_after_date"],
      [{ ...row, leadDays: -1 }, "moment_lead_days"],
      [{ ...row, countries: [], leadDays: 7 }, "moment_countries"],
    ];
    for (const [values, constraint] of refusals) {
      await expect(connection.db.insert(moment).values(values), constraint).rejects.toMatchObject({
        cause: { constraint },
      });
    }
  });
});
