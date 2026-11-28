import { execFileSync } from "node:child_process";
import { loadLocalEnv } from "@piggy/db/env";
import { emptyDatabase, testDatabaseUrl } from "@piggy/db/testing";

loadLocalEnv();

/**
 * Before the smoke: its database emptied, then built by the same commands
 * The owner runs: migrate, seed, and the test owner from `.env.local`.
 */
const url = process.env.DATABASE_URL;
if (url !== testDatabaseUrl("e2e"))
  throw new Error("prepare runs only on the smoke's own database");

await emptyDatabase(url);
for (const script of [["db:migrate"], ["db:seed"], ["owner:create", "--from-env"]]) {
  execFileSync("pnpm", ["-w", ...script], { stdio: "inherit", env: process.env });
}
