import { loadLocalEnv, requireEnv } from "../env.ts";
import { migrateAndCount, migrationsFolder } from "../migrate.ts";

/** `pnpm db:migrate`: this package's migrations, on `DATABASE_URL` from `.env.local`. */
loadLocalEnv();
console.log(await migrateAndCount(requireEnv("DATABASE_URL"), migrationsFolder));
