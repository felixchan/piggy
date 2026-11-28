import { fileURLToPath } from "node:url";
import { requireEnv } from "../env.ts";
import { migrateAndCount } from "../migrate.ts";

/**
 * The box's migrate: bundled by `pnpm --filter @piggy/db bundle` to
 * `dist/migrate.mjs`, beside a copy of `migrations/`, so the folder it runs
 * is the one beside it (`/srv/piggy/migrations/migrations` on the box).
 * `DATABASE_URL` comes from the environment only: the box has no `.env.local`.
 */
const beside = fileURLToPath(new URL("./migrations", import.meta.url));
console.log(await migrateAndCount(requireEnv("DATABASE_URL"), beside));
