import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { connect, type Database } from "./client.ts";

/** This package's migrations: the SQL `pnpm db:generate` writes. */
export const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

/** How many migrations a folder holds: the entries of drizzle-kit's journal. */
export const migrationsIn = (folder: string = migrationsFolder): number => {
  const journal = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: readonly unknown[];
  };
  return journal.entries.length;
};

/** How many migrations a database has run: the rows of Drizzle's own table. */
export const migrationsRun = async (db: Database): Promise<number> => {
  const { rows } = await db.execute<{ count: number }>(
    sql`select count(*)::int as count from drizzle.__drizzle_migrations`,
  );
  return rows[0]?.count ?? 0;
};

/** Applies every SQL migration in a folder (this package's by default) that has not run yet. */
export const migrateDatabase = async (
  url: string,
  folder: string = migrationsFolder,
): Promise<void> => {
  const { db, close } = connect(url);
  try {
    await migrate(db, { migrationsFolder: folder });
  } finally {
    await close();
  }
};

/**
 * `pnpm db:migrate` on the Mac and `migrate.mjs` on the box: a folder's
 * migrations run on `url`, then how many the database has run, of how many
 * the folder holds.
 */
export const migrateAndCount = async (url: string, folder: string): Promise<string> => {
  await migrateDatabase(url, folder);
  const { db, close } = connect(url);
  try {
    const run = await migrationsRun(db);
    const { pathname, host } = new URL(url);
    return `migrated ${pathname.slice(1)} at ${host}: ${run} of ${migrationsIn(folder)} migrations`;
  } finally {
    await close();
  }
};
