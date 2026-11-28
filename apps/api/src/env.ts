import { fileURLToPath } from "node:url";
import { OwnerZone } from "@piggy/core";
import { loadLocalEnv } from "@piggy/db/env";
import { FetchMode } from "@piggy/fetch";
import { parseKey } from "@piggy/secrets";
import { z } from "zod";

/** `playbooks/` at the repository's root. */
export const repositoryPlaybooks = fileURLToPath(new URL("../../../playbooks", import.meta.url));

/** `portal/` at the repository's root: the folder the creators' portal reads by default. */
export const repositoryPortalFiles = fileURLToPath(new URL("../../../portal", import.meta.url));

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(32, "generate one: openssl rand -base64 32"),
  BETTER_AUTH_URL: z.url().default("http://127.0.0.1:4310"),
  /** Seals every connection's secret: 32 bytes of base64. Generate one: openssl rand -base64 32 */
  PIGGY_SECRET_KEY: z.string().refine((key) => {
    try {
      return parseKey(key).length === 32;
    } catch {
      return false;
    }
  }, "32 bytes of base64: generate one with openssl rand -base64 32"),
  /** How a connection's check reaches its service: live, or recordings (none yet). */
  PIGGY_FETCH: FetchMode.default("live"),
  PORT: z.coerce.number().int().positive().default(4311),
  /** Loopback until the phone reaches it over Tailscale. */
  HOST: z.string().min(1).default("127.0.0.1"),
  /**
   * Where the world reaches Piggy, over HTTPS: a webhook's address is made
   * from it. Unset until one exists, and every webhook waits for it.
   */
  PIGGY_PUBLIC_URL: z.url({ protocol: /^https$/ }).optional(),
  /**
   * The box sets it true: until the owner turns two-factor on, the console
   * offers only Settings. Unset on the Mac, and nothing changes.
   */
  PIGGY_REQUIRE_TWO_FACTOR: z.stringbool().default(false),
  /** Set by `pnpm start`: the built console, served beside `/api` on one port. */
  PIGGY_CONSOLE_DIST: z.string().min(1).optional(),
  /** The playbooks' folder: the repository's own, unless the box puts it beside its bundle. */
  PIGGY_PLAYBOOKS: z.string().min(1).default(repositoryPlaybooks),
  /** The portal's files, as the portal reads them: the seed reads each project's theme there. */
  PIGGY_PORTAL_FILES: z.string().min(1).default(repositoryPortalFiles),
  /** The owner's zone (IANA): `UTC` unless set. */
  PIGGY_TIMEZONE: OwnerZone,
});
export type Env = z.infer<typeof Env>;

export const readEnv = (): Env => {
  loadLocalEnv();
  return Env.parse(process.env);
};
