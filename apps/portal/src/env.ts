import { OwnerZone } from "@piggy/core";
import { loadLocalEnv } from "@piggy/db/env";
import { parseKey } from "@piggy/secrets";
import { z } from "zod";
import { repositoryFiles } from "./files.ts";

const Env = z.object({
  DATABASE_URL: z.string().min(1),
  /** The creators' auth secret is derived from it, under a name of its own. */
  BETTER_AUTH_SECRET: z.string().min(32, "generate one: openssl rand -base64 32"),
  /** Signs the invitations and keys the networks' hashes. */
  PIGGY_SECRET_KEY: z.string().refine((key) => {
    try {
      return parseKey(key).length === 32;
    } catch {
      return false;
    }
  }, "32 bytes of base64"),
  /**
   * Its own name, never `PORT`: on the box the api's settings file sets
   * `PORT` for the api, and systemd lets a settings file win over a unit's
   * own line.
   */
  PIGGY_PORTAL_PORT: z.coerce.number().int().positive().default(4312),
  /** Loopback: Caddy is the front door on the box. */
  HOST: z.string().min(1).default("127.0.0.1"),
  /** The portal's files: the repository's `portal/`, unless the box puts them beside its bundle. */
  PIGGY_PORTAL_FILES: z.string().min(1).default(repositoryFiles),
  /**
   * The Mac's `.env.local` sets it true, so a draft agreement can be signed
   * there for testing; the box never does.
   */
  PIGGY_ALLOW_DRAFT_AGREEMENT: z.stringbool().default(false),
  /** The owner's zone (IANA), the api's and the worker's: the day a creator's year is counted in. */
  PIGGY_TIMEZONE: OwnerZone,
});
export type PortalEnv = z.infer<typeof Env>;

export const readEnv = (): PortalEnv => {
  loadLocalEnv();
  return Env.parse(process.env);
};
