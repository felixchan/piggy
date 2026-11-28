import { OwnerZone } from "@piggy/core";
import { loadLocalEnv } from "@piggy/db/env";
import { FetchMode } from "@piggy/fetch";
import { z } from "zod";
import { startWorker } from "./worker.ts";

loadLocalEnv();
const env = z
  .object({
    DATABASE_URL: z.string().min(1),
    PIGGY_FETCH: FetchMode.default("live"),
    PIGGY_TIMEZONE: OwnerZone,
  })
  .parse(process.env);

const worker = await startWorker({
  databaseUrl: env.DATABASE_URL,
  fetch: env.PIGGY_FETCH,
  zone: env.PIGGY_TIMEZONE,
});

const shutdown = async () => {
  await worker.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
