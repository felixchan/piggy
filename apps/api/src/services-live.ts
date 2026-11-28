import { connectionStore } from "@piggy/connections";
import { connectors } from "@piggy/connectors";
import { connect, openQueue } from "@piggy/db";
import { fetches } from "@piggy/fetch";
import { importers } from "@piggy/importers";
import { importService } from "@piggy/imports";
import { jsonLog, keyringOf, readReference, signReference } from "@piggy/secrets";
import { authService, createAuth } from "./auth.ts";
import type { Env } from "./env.ts";
import type { Services } from "./services.ts";

/**
 * The real services: Postgres, the queue as a producer, Better Auth, the
 * connection store under `PIGGY_SECRET_KEY` (a check that turns a
 * connection ok wakes its work), the gentle fetch (with
 * `PIGGY_FETCH=fixtures`, a check is answered by its connector's
 * recordings where it has them), the redacting log, the signed references,
 * the playbooks, and whether the owner must turn two-factor on first.
 */
export const openServices = async (
  env: Env,
): Promise<Services & { close: () => Promise<void> }> => {
  const connection = connect(env.DATABASE_URL);
  const queue = await openQueue(env.DATABASE_URL, "producer", env.PIGGY_TIMEZONE);
  const keyring = keyringOf(env.PIGGY_SECRET_KEY);
  const ownUrl = env.PIGGY_PUBLIC_URL ?? env.BETTER_AUTH_URL;
  const auth = createAuth(connection.db, {
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
  });
  return {
    db: connection.db,
    queue,
    connections: connectionStore({ db: connection.db, keyring, queue }),
    imports: importService({ db: connection.db, queue, importers, zone: env.PIGGY_TIMEZONE }),
    fetch: await fetches[env.PIGGY_FETCH](connectors),
    log: jsonLog(),
    publicUrl: env.PIGGY_PUBLIC_URL ?? null,
    doorUrl: new URL("/mcp", ownUrl).toString(),
    pagesUrl: ownUrl,
    references: {
      sign: (owner, id) => signReference(keyring, owner, id),
      read: (token) => readReference(keyring, token),
    },
    playbooks: env.PIGGY_PLAYBOOKS,
    requireTwoFactor: env.PIGGY_REQUIRE_TWO_FACTOR,
    zone: env.PIGGY_TIMEZONE,
    auth: authService(auth),
    close: async () => {
      await queue.stop();
      await connection.close();
    },
  };
};
