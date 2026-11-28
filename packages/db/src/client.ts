import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema/index.ts";

export type Database = NodePgDatabase<typeof schema>;

/** One transaction's handle: what `db.transaction` hands its callback. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface Connection {
  db: Database;
  close: () => Promise<void>;
}

/** One `pg` pool behind Drizzle. The only thing the code knows is the URL. */
export const connect = (url: string): Connection => {
  const pool = new pg.Pool({ connectionString: url, application_name: "piggy" });
  return { db: drizzle({ client: pool, schema }), close: () => pool.end() };
};

/** The first row of a statement that always returns one, such as an insert. */
export const one = <T>(rows: readonly T[]): T => {
  const [row] = rows;
  if (row === undefined) throw new Error("expected a row, got none");
  return row;
};
