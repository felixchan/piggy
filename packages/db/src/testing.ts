import pg from "pg";
import { requireEnv } from "./env.ts";
import { migrateDatabase } from "./migrate.ts";

const testName = /^piggy_test(_[a-z0-9]+)*$/;
const namespacePart = /^[a-z0-9]+$/;

/**
 * The worktree's own share of the test server, so two writers on one stack
 * never empty each other's databases: `PIGGY_TEST_NAMESPACE`, unset by
 * default.
 */
const testNamespace = (): readonly string[] => {
  const namespace = process.env.PIGGY_TEST_NAMESPACE;
  if (!namespace) return [];
  if (!namespacePart.test(namespace)) {
    throw new Error(`PIGGY_TEST_NAMESPACE "${namespace}": lowercase letters and digits only`);
  }
  return [namespace];
};

/** `piggy_test_<suite>`, or `piggy_test_<namespace>_<suite>` inside a namespace. */
export const testDatabaseName = (suite: string): string =>
  ["piggy_test", ...testNamespace(), suite].join("_");

/**
 * A test database of its own for each suite, beside the local one, on the
 * server `PIGGY_TEST_DATABASE_URL` names.
 */
export const testDatabaseUrl = (suite: string): string => {
  const url = new URL(requireEnv("PIGGY_TEST_DATABASE_URL"));
  url.pathname = `/${testDatabaseName(suite)}`;
  return url.toString();
};

/**
 * The name of the test database a URL points at, or a refusal: anything
 * not `piggy_test…` is somebody's real data.
 */
export const testDatabaseOf = (url: string, doing: string): string => {
  const name = new URL(url).pathname.slice(1);
  if (!testName.test(name)) throw new Error(`refusing to ${doing} "${name}": not a test database`);
  return name;
};

/** Drops and recreates a test database, empty. Refuses any name not `piggy_test…`. */
export const emptyDatabase = async (url: string): Promise<void> => {
  const name = testDatabaseOf(url, "empty");
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await client.query(`CREATE DATABASE "${name}"`);
  } finally {
    await client.end();
  }
};

/** An empty test database with every migration applied. */
export const freshDatabase = async (suite: string): Promise<string> => {
  const url = testDatabaseUrl(suite);
  await emptyDatabase(url);
  await migrateDatabase(url);
  return url;
};
