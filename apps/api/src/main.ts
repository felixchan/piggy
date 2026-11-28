import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createApp } from "./app.ts";
import { readEnv } from "./env.ts";
import { openServices } from "./services-live.ts";

const env = readEnv();
const services = await openServices(env);
const server = new Hono().route("/", createApp(services));

// `pnpm start`: the built console beside `/api`, on one port.
if (env.PIGGY_CONSOLE_DIST) {
  const root = env.PIGGY_CONSOLE_DIST;
  server.use("/*", serveStatic({ root }));
  server.get("*", serveStatic({ root, path: "index.html" }));
}

const listening = serve({ fetch: server.fetch, port: env.PORT, hostname: env.HOST }, (info) =>
  console.log(`piggy api on http://${info.address}:${info.port} (pid ${process.pid})`),
);

const shutdown = async () => {
  listening.close();
  await services.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
