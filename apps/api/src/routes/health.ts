import { migrationsRun } from "@piggy/db";
import { Hono } from "hono";
import type { Services } from "../services.ts";

/**
 * `GET /api/health`, outside the owner's session: whether the api reads its
 * database, and how many migrations that database has run, which the deploy
 * compares with the count its bundle carries. 503 when the database can't be read.
 */
export const healthRoutes = ({ db, log }: Services) =>
  new Hono().get("/", async (c) => {
    try {
      return c.json({ ok: true as const, migrations: await migrationsRun(db) });
    } catch (error) {
      log("health: the database can't be read", { error });
      return c.json({ ok: false as const, migrations: null }, 503);
    }
  });
