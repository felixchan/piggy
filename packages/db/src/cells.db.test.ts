import { inputKey, type RunStatus } from "@piggy/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Connection, connect } from "./client.ts";
import * as runs from "./runs.ts";
import { freshDatabase } from "./testing.ts";

let connection: Connection;

beforeAll(async () => {
  connection = connect(await freshDatabase("cells"));
});
afterAll(() => connection?.close());

const start = Date.now() - 3_600_000;

/** One run, `minute` minutes after the start, left in `status`. */
const make = async (
  toolId: string,
  input: Record<string, unknown>,
  minute: number,
  status: RunStatus,
) => {
  const tool = { id: toolId, version: 1 };
  const [made] = await runs.insert(connection.db, [
    {
      toolId,
      toolVersion: 1,
      input,
      inputKey: await inputKey(tool, input),
      trigger: "manual",
      queuedAt: new Date(start + minute * 60_000),
    },
  ]);
  if (!made) throw new Error("no run");
  if (status === "succeeded") await runs.succeed(connection.db, made.id, { minute });
  if (status === "failed") await runs.fail(connection.db, made.id, "no");
  if (status === "running") await runs.start(connection.db, made.id);
  return made.id;
};

const query = {
  toolIds: ["appstore-search", "appstore-suggestions"],
  terms: ["uv index", "Sunscreen"],
  countries: ["us", "au"],
};

describe("the latest run per tool, term and country", () => {
  it("is the newest succeeded run in each cell, whatever its other inputs", async () => {
    const search = (term: string, country: string, limit = 50) => ({ term, country, limit });
    const suggest = (term: string, country: string, expand = false) => ({ term, country, expand });
    const ids = {
      // Two searches in one cell, with different limits: the newest wins.
      older: await make("appstore-search", search("uv index", "us", 50), 1, "succeeded"),
      newest: await make("appstore-search", search("UV Index", "us", 10), 2, "succeeded"),
      // A newer run that failed, and one still running, are never the latest.
      failed: await make("appstore-search", search("uv index", "us"), 3, "failed"),
      running: await make("appstore-search", search("uv index", "us"), 4, "running"),
      // The same term in another country is another cell.
      au: await make("appstore-search", search("uv index", "au"), 1, "succeeded"),
      // Another tool's runs are its own cells, with or without expand.
      plain: await make("appstore-suggestions", suggest("uv index", "us"), 1, "succeeded"),
      expanded: await make("appstore-suggestions", suggest("uv index", "us", true), 5, "succeeded"),
      sunscreen: await make("appstore-suggestions", suggest("sunscreen", "au"), 1, "succeeded"),
      // Not asked for: another term, another country, another tool.
      otherTerm: await make("appstore-search", search("uv", "us"), 6, "succeeded"),
      otherCountry: await make("appstore-search", search("uv index", "nz"), 6, "succeeded"),
      otherTool: await make("web-suggestions", suggest("uv index", "us"), 6, "succeeded"),
      queued: await make("appstore-suggestions", suggest("sunscreen", "us"), 7, "queued"),
    };

    const latest = await runs.latestPerCell(connection.db, { ...query, statuses: ["succeeded"] });
    expect(latest.map((cell) => [cell.run.toolId, cell.term, cell.country, cell.run.id])).toEqual([
      ["appstore-search", "uv index", "au", ids.au],
      ["appstore-search", "uv index", "us", ids.newest],
      ["appstore-suggestions", "sunscreen", "au", ids.sunscreen],
      ["appstore-suggestions", "uv index", "us", ids.expanded],
    ]);

    const asking = await runs.latestPerCell(connection.db, {
      ...query,
      statuses: ["queued", "running"],
    });
    expect(asking.map((cell) => [cell.run.toolId, cell.term, cell.country, cell.run.id])).toEqual([
      ["appstore-search", "uv index", "us", ids.running],
      ["appstore-suggestions", "sunscreen", "us", ids.queued],
    ]);
  });

  it("is nothing when a list is empty", async () => {
    expect(
      await runs.latestPerCell(connection.db, { ...query, terms: [], statuses: ["succeeded"] }),
    ).toEqual([]);
  });
});
