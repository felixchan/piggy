import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "@piggy/db/env";
import { testDatabaseUrl } from "@piggy/db/testing";
import { defineConfig } from "@playwright/test";

loadLocalEnv();

/**
 * The smoke runs against its own database, on its own port, with recorded
 * replies; the creators' portal on the port after it. `PIGGY_SMOKE_PORT`
 * moves both, so two worktrees can run it at once.
 */
const SMOKE_PORT = Number(process.env.PIGGY_SMOKE_PORT ?? 4319);
/** The smoke's portal, beside its api: the next port. */
const SMOKE_PORTAL_PORT = SMOKE_PORT + 1;
const smokeURL = `http://127.0.0.1:${SMOKE_PORT}`;
const smokeDatabase = testDatabaseUrl("e2e");

const pictures = process.env.PIGGY_PICTURES === "1";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  use: {
    // The installed Chrome: nothing to download.
    channel: "chrome",
    baseURL: pictures ? (process.env.PIGGY_PICTURES_URL ?? "http://127.0.0.1:4310") : smokeURL,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "smoke", testMatch: "smoke.spec.ts" },
    { name: "pictures", testMatch: "pictures.spec.ts" },
  ],
  // `pnpm start` exactly as the owner runs it, on the smoke's database and port.
  webServer: pictures
    ? undefined
    : {
        command: "pnpm exec tsx e2e/prepare.ts && pnpm -w start",
        url: `${smokeURL}/api/auth/ok`,
        timeout: 120_000,
        reuseExistingServer: false,
        stdout: "pipe",
        env: {
          DATABASE_URL: smokeDatabase,
          PORT: String(SMOKE_PORT),
          BETTER_AUTH_URL: smokeURL,
          PIGGY_FETCH: "fixtures",
          PIGGY_PORTAL_PORT: String(SMOKE_PORTAL_PORT),
          // The sample's own files, whatever `.env.local` points the apps at: the seed's
          // theme, the portal's pages and the agents' playbook are Tidewise's.
          PIGGY_PORTAL_FILES: fileURLToPath(new URL("../../portal", import.meta.url)),
          PIGGY_PLAYBOOKS: fileURLToPath(new URL("../../playbooks", import.meta.url)),
          // The smoke signs the sample's draft agreement; the box never allows it.
          PIGGY_ALLOW_DRAFT_AGREEMENT: "true",
          // The owner's zone the smoke was written in, whatever `.env.local` says.
          PIGGY_TIMEZONE: "America/Chicago",
        },
      },
});
