import { type Connection, connect } from "@piggy/db";
import { migrationsIn } from "@piggy/db/migrate";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { testServices } from "./testing.ts";

let migrated: Connection;
/** A server nothing listens on: the database that can't be read. */
let unreachable: Connection;

beforeAll(async () => {
  migrated = connect(await freshDatabase("health"));
  unreachable = connect("postgresql://postgres:postgres@127.0.0.1:1/piggy_test_unreachable");
});

afterAll(async () => {
  await migrated?.close();
  await unreachable?.close();
});

const health = async (connection: Connection, logged: string[] = []) => {
  const app = createApp(
    testServices(connection.db, {
      // Signed out: health is outside the owner's session.
      auth: { handler: async () => new Response(null, { status: 404 }), session: async () => null },
      log: (message) => logged.push(message),
    }),
  );
  const response = await app.request("/api/health");
  return { status: response.status, body: await response.json() };
};

describe("GET /api/health", () => {
  it("answers ok, signed out, with every migration the package holds", async () => {
    expect(await health(migrated)).toEqual({
      status: 200,
      body: { ok: true, migrations: migrationsIn() },
    });
  });

  it("answers 503 when the database can't be read, and logs why", async () => {
    const logged: string[] = [];
    expect(await health(unreachable, logged)).toEqual({
      status: 503,
      body: { ok: false, migrations: null },
    });
    expect(logged).toEqual(["health: the database can't be read"]);
  });
});
