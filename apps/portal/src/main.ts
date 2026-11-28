import { serve } from "@hono/node-server";
import { connect, openQueue } from "@piggy/db";
import { jsonLog, keyringOf } from "@piggy/secrets";
import { createPortal } from "./app.ts";
import { readEnv } from "./env.ts";
import { portalFiles } from "./files.ts";
import { portalServices } from "./services.ts";

const env = readEnv();
const connection = connect(env.DATABASE_URL);
const queue = await openQueue(env.DATABASE_URL, "producer", env.PIGGY_TIMEZONE);
const services = portalServices({
  db: connection.db,
  wake: queue.wake,
  keyring: keyringOf(env.PIGGY_SECRET_KEY),
  secret: env.BETTER_AUTH_SECRET,
  files: portalFiles(env.PIGGY_PORTAL_FILES),
  allowDraftAgreement: env.PIGGY_ALLOW_DRAFT_AGREEMENT,
  zone: env.PIGGY_TIMEZONE,
  log: jsonLog(),
});

const listening = serve(
  { fetch: createPortal(services).fetch, port: env.PIGGY_PORTAL_PORT, hostname: env.HOST },
  (info) => console.log(`piggy portal on http://${info.address}:${info.port} (pid ${process.pid})`),
);

const shutdown = async () => {
  listening.close();
  await queue.stop();
  await connection.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
