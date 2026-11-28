import type { ConnectionStore } from "@piggy/connections";
import type { Log } from "@piggy/core";
import type { Database, Queue } from "@piggy/db";
import type { ImportService } from "@piggy/imports";
import type { ReadReference } from "@piggy/secrets";

export interface Session {
  user: { id: string; email: string; name: string; twoFactorEnabled: boolean };
}

/** What the routes are given. Tests hand in stand-ins; `main.ts` hands in the real ones. */
export interface Services {
  db: Database;
  queue: Pick<
    Queue,
    | "sendRuns"
    | "syncWatch"
    | "removeWatch"
    | "sendImport"
    | "syncImport"
    | "sendCodes"
    | "sendCodesSweep"
    | "sendSettle"
    | "sendPayeesSync"
    | "sendPayouts"
    | "wake"
  >;
  auth: {
    handler: (request: Request) => Promise<Response>;
    session: (headers: Headers) => Promise<Session | null>;
  };
  /** A project's connections; the one place the api seals or opens a secret. */
  connections: ConnectionStore;
  /** A project's imports: Run now, and each connection's daily schedule kept in step. */
  imports: ImportService;
  /** The gentle fetch, which a connection's check reaches its service through. */
  fetch: typeof fetch;
  /** Every line redacted (`@piggy/secrets`'s `jsonLog`). */
  log: Log;
  /** Where the world reaches Piggy (`PIGGY_PUBLIC_URL`); null until it can, so no webhook is on. */
  publicUrl: string | null;
  /** The door's address, to give an agent: `<public url, or the api's own>/mcp`. */
  doorUrl: string;
  /**
   * Where a person outside reaches Piggy's own pages, such as an
   * unsubscribe link: `PIGGY_PUBLIC_URL`, or the api's own on the Mac;
   * null when there is neither, and no message can be sent.
   */
  pagesUrl: string | null;
  /** Signs and reads the references Piggy gives outside (`@piggy/secrets`), under `PIGGY_SECRET_KEY`. */
  references: {
    sign: (owner: string, id: string) => string;
    read: (token: string) => ReadReference | undefined;
  };
  /** The playbooks' folder: `playbooks/<project slug>/*.md`, served read-only through the door. */
  playbooks: string;
  /**
   * `PIGGY_REQUIRE_TWO_FACTOR` (the box's setting): until the owner turns
   * two-factor on, every owner route but `/api/session` answers "turn on
   * two-factor first". False on the Mac.
   */
  requireTwoFactor: boolean;
  /**
   * `PIGGY_TIMEZONE`, the owner's zone: the day a payout's year and the
   * Payouts page are counted in. The console learns it from `/api/session`.
   */
  zone: string;
}

export interface AppEnv {
  Variables: { session: Session };
}
