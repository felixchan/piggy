import type { ConnectionStatus, ProjectHue } from "@piggy/core";
import { and, asc, eq, getTableColumns, sql } from "drizzle-orm";
import { type Database, one, type Transaction } from "./client.ts";
import { connection, project } from "./schema/index.ts";

/** A secret as it is stored: what `@piggy/secrets` sealed, and the key's version. */
export interface SealedSecret {
  ciphertext: string;
  version: number;
}

const {
  secret: _ciphertext,
  secretVersion: _version,
  webhookSecret: _webhookCiphertext,
  webhookSecretVersion: _webhookVersion,
  ...plain
} = getTableColumns(connection);

/**
 * What every query but `sealedOf` selects: the row without its ciphertexts,
 * and whether each is saved. A ciphertext leaves the database by one door.
 */
const shown = {
  ...plain,
  hasSecret: sql<boolean>`${connection.secret} is not null`,
  hasWebhookSecret: sql<boolean>`${connection.webhookSecret} is not null`,
};

export type Connection = Omit<
  typeof connection.$inferSelect,
  "secret" | "secretVersion" | "webhookSecret" | "webhookSecretVersion"
> & {
  hasSecret: boolean;
  hasWebhookSecret: boolean;
};

const sealedOrNull = (ciphertext: string | null, version: number | null): SealedSecret | null =>
  ciphertext === null || version === null ? null : { ciphertext, version };

const at = (projectId: string, kind: string) =>
  and(eq(connection.projectId, projectId), eq(connection.kind, kind));

/** A project's connections, by kind. */
export const list = (db: Database, projectId: string): Promise<Connection[]> =>
  db
    .select(shown)
    .from(connection)
    .where(eq(connection.projectId, projectId))
    .orderBy(asc(connection.kind));

/** Every project's connections: for keeping their import schedules in step. */
export const all = (db: Database): Promise<Connection[]> =>
  db.select(shown).from(connection).orderBy(asc(connection.projectId), asc(connection.kind));

export const get = async (
  db: Database | Transaction,
  projectId: string,
  kind: string,
): Promise<Connection | undefined> =>
  (await db.select(shown).from(connection).where(at(projectId, kind)).limit(1))[0];

export interface Sealed {
  settings: Record<string, unknown>;
  secret: SealedSecret | null;
  webhookSecret: SealedSecret | null;
}

/** The settings and the sealed secrets, for opening. Only `@piggy/connections` calls it. */
export const sealedOf = async (
  db: Database,
  projectId: string,
  kind: string,
): Promise<Sealed | undefined> => {
  const row = (
    await db
      .select({
        settings: connection.settings,
        ciphertext: connection.secret,
        version: connection.secretVersion,
        webhookCiphertext: connection.webhookSecret,
        webhookVersion: connection.webhookSecretVersion,
      })
      .from(connection)
      .where(at(projectId, kind))
      .limit(1)
  )[0];
  return (
    row && {
      settings: row.settings,
      secret: sealedOrNull(row.ciphertext, row.version),
      webhookSecret: sealedOrNull(row.webhookCiphertext, row.webhookVersion),
    }
  );
};

export interface SaveRow {
  projectId: string;
  kind: string;
  settings: Record<string, unknown>;
  /** Left out, the stored secret stays. */
  secret?: SealedSecret;
}

/**
 * Makes or replaces a connection's settings, and its secret when one is
 * given. What was saved has not been checked, so its status starts over.
 */
export const save = async (db: Database, row: SaveRow): Promise<Connection> => {
  const sealed = row.secret && { secret: row.secret.ciphertext, secretVersion: row.secret.version };
  const fresh = {
    settings: row.settings,
    status: "unchecked" as const,
    lastCheckedAt: null,
    lastError: null,
  };
  return one(
    await db
      .insert(connection)
      .values({ projectId: row.projectId, kind: row.kind, ...fresh, ...sealed })
      .onConflictDoUpdate({
        target: [connection.projectId, connection.kind],
        set: { ...fresh, ...sealed, updatedAt: new Date() },
      })
      .returning(shown),
  );
};

/** Replaces the webhook's secret Piggy made. Nothing else changes: it needs no check. */
export const saveWebhookSecret = async (
  db: Database,
  projectId: string,
  kind: string,
  sealed: SealedSecret,
): Promise<Connection | undefined> =>
  (
    await db
      .update(connection)
      .set({
        webhookSecret: sealed.ciphertext,
        webhookSecretVersion: sealed.version,
        updatedAt: new Date(),
      })
      .where(at(projectId, kind))
      .returning(shown)
  )[0];

/** What a check found: ok, or failing with the error. */
export const record = async (
  db: Database,
  projectId: string,
  kind: string,
  result: { status: Exclude<ConnectionStatus, "unchecked">; error: string | null },
): Promise<Connection | undefined> =>
  (
    await db
      .update(connection)
      .set({ status: result.status, lastError: result.error, lastCheckedAt: new Date() })
      .where(at(projectId, kind))
      .returning(shown)
  )[0];

export const remove = async (
  db: Database,
  projectId: string,
  kind: string,
): Promise<Connection | undefined> =>
  (await db.delete(connection).where(at(projectId, kind)).returning(shown))[0];

export type ConnectionWithProject = Connection & {
  project: { slug: string; name: string; hue: ProjectHue };
};

/** Every project's connections in one state, newest check first: home's "needs you". */
export const withStatus = async (
  db: Database,
  status: ConnectionStatus,
): Promise<ConnectionWithProject[]> =>
  db
    .select({ ...shown, project: { slug: project.slug, name: project.name, hue: project.hue } })
    .from(connection)
    .innerJoin(project, eq(project.id, connection.projectId))
    .where(eq(connection.status, status))
    .orderBy(sql`${connection.lastCheckedAt} desc nulls last`, asc(project.name));
