import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { type ConnectorKind, type ConnectorOf, connectors, getConnector } from "@piggy/connectors";
import {
  type AnyConnector,
  type CheckResult,
  type ConnectionStatus,
  type ConnectorContext,
  checkReasons,
  type Delivery,
  type FormField,
  failed,
  formFields,
  type HelpStep,
  type OpenedOf,
  type ProjectHue,
} from "@piggy/core";
import { connections, type Database, type ProjectConnection, type Queue } from "@piggy/db";
import { describeError, type Keyring, open, redactText, SecretRefused, seal } from "@piggy/secrets";
import { wakes } from "./wakes.ts";

/**
 * There is nothing to open: no connection of that kind for the project
 * (`none`), or one saved without its secret (`no-secret`).
 */
export class NotConnected extends Error {
  override readonly name = "NotConnected";

  constructor(
    readonly projectId: string,
    readonly kind: string,
    readonly why: "none" | "no-secret",
  ) {
    super(
      `project ${projectId} has no ${why === "none" ? "" : "secret for its "}${kind} connection`,
    );
  }
}

/** A connection as the api shows it: its connector's form and help, and never its secret. */
export interface ConnectionView {
  kind: string;
  title: string;
  summary: string;
  help: readonly HelpStep[];
  form: { settings: FormField[]; secret: FormField[] };
  /** False until settings are saved; then the rest is what was saved. */
  saved: boolean;
  settings: Record<string, unknown>;
  hasSecret: boolean;
  status: ConnectionStatus;
  lastCheckedAt: Date | null;
  lastError: string | null;
  /** Where its service can send events itself: how to switch it on, and whether its secret is made. */
  webhook: { help: readonly HelpStep[]; made: boolean } | null;
}

export interface FailingConnection {
  kind: string;
  title: string;
  project: { slug: string; name: string; hue: ProjectHue };
  lastCheckedAt: Date | null;
  lastError: string | null;
}

export interface StoreDeps {
  db: Database;
  keyring: Keyring;
  /** Where a connection turning ok asks for its project's waiting work (`wakes`); the worker's store checks nothing. */
  queue?: Pick<Queue, "wake">;
}

export interface SaveValues {
  /** Already valid for the connector's settings schema. */
  settings: Record<string, unknown>;
  /** Already valid for the connector's secret schema; left out, the stored one stays. */
  secret?: Record<string, unknown>;
}

/** A connector's settings, as its schema parses them. */
export type SettingsOf<K extends ConnectorKind> = OpenedOf<ConnectorOf<K>>["settings"];

/** What a sealed secret is bound to: it opens for this project's connection of this kind only. */
const ownerOf = (projectId: string, kind: string) => `${projectId}/${kind}`;

/** What the webhook's secret is bound to: it never opens as the connection's own, nor the reverse. */
const webhookOwnerOf = (projectId: string, kind: string) => `${ownerOf(projectId, kind)}/webhook`;

/** Two texts compared in constant time, whatever their lengths. */
const sameText = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const connectorOf = (kind: string): AnyConnector => {
  const connector = getConnector(kind);
  if (!connector) throw new Error(`no connector "${kind}" in the registry`);
  return connector;
};

const viewOf = (connector: AnyConnector, row: ProjectConnection | undefined): ConnectionView => ({
  kind: connector.kind,
  title: connector.title,
  summary: connector.summary,
  help: connector.help,
  form: { settings: formFields(connector.settings), secret: formFields(connector.secret) },
  saved: row !== undefined,
  settings: row?.settings ?? {},
  hasSecret: row?.hasSecret ?? false,
  status: row?.status ?? "unchecked",
  lastCheckedAt: row?.lastCheckedAt ?? null,
  lastError: row?.lastError ?? null,
  webhook: connector.webhook
    ? { help: connector.webhook.help, made: row?.hasWebhookSecret ?? false }
    : null,
});

/** What a failed check stores and shows: where to look, then the detail, redacted. */
const errorOf = (result: CheckResult): string | null =>
  result.ok
    ? null
    : redactText(`${checkReasons[result.failure.reason]}. ${result.failure.message}`);

/** A secret sealed under a key the keyring no longer holds, or changed. */
const UNOPENABLE =
  "The saved key can't be opened: PIGGY_SECRET_KEY has changed, or the row was altered. Save the key again.";

/**
 * A project's connections: where every importer reads its keys from, and
 * the one place a secret is sealed or opened. The api and the worker each
 * make one from their database and the keyring.
 */
export const connectionStore = ({ db, keyring, queue }: StoreDeps) => {
  /**
   * The settings and the decrypted secret of a project's connection, typed
   * by its connector, or `NotConnected`. A secret that won't open throws
   * `SecretRefused`.
   */
  const openConnection = async <K extends ConnectorKind>(
    projectId: string,
    kind: K,
  ): Promise<OpenedOf<ConnectorOf<K>>> => {
    const connector = connectorOf(kind);
    const row = await connections.sealedOf(db, projectId, kind);
    if (!row) throw new NotConnected(projectId, kind, "none");
    if (!row.secret) throw new NotConnected(projectId, kind, "no-secret");
    const plaintext = open(keyring, row.secret, ownerOf(projectId, kind));
    return {
      settings: connector.settings.parse(row.settings),
      secret: connector.secret.parse(JSON.parse(plaintext)),
    } as OpenedOf<ConnectorOf<K>>;
  };

  /**
   * The saved settings of a project's connection, typed by its connector:
   * what isn't secret, read without opening anything. Undefined while none
   * is saved, or once what was saved no longer parses.
   */
  const settingsOf = async <K extends ConnectorKind>(
    projectId: string,
    kind: K,
  ): Promise<SettingsOf<K> | undefined> => {
    const row = await connections.get(db, projectId, kind);
    const parsed = row && connectorOf(kind).settings.safeParse(row.settings);
    return (parsed?.success ? parsed.data : undefined) as SettingsOf<K> | undefined;
  };

  /** Opens the connection and runs its connector's check. Only `NotConnected` is thrown. */
  const attempt = async (
    projectId: string,
    kind: ConnectorKind,
    ctx: ConnectorContext,
  ): Promise<CheckResult> => {
    let opened: Awaited<ReturnType<typeof openConnection>>;
    try {
      opened = await openConnection(projectId, kind);
    } catch (error) {
      if (error instanceof SecretRefused) return failed("secret", UNOPENABLE);
      throw error;
    }
    try {
      return await connectorOf(kind).check(opened, ctx);
    } catch (error) {
      // The network, a timeout: the connector understood no answer.
      return failed("unavailable", describeError(error));
    }
  };

  return {
    openConnection,

    settingsOf,

    /** Every connector, with this project's connection of its kind where there is one. */
    list: async (projectId: string): Promise<ConnectionView[]> => {
      const rows = new Map((await connections.list(db, projectId)).map((row) => [row.kind, row]));
      return connectors.map((connector) => viewOf(connector, rows.get(connector.kind)));
    },

    /** Saves the settings, and the secret sealed when one is given. It starts unchecked. */
    save: async (projectId: string, kind: ConnectorKind, values: SaveValues) => {
      const secret =
        values.secret && seal(keyring, JSON.stringify(values.secret), ownerOf(projectId, kind));
      const row = await connections.save(db, {
        projectId,
        kind,
        settings: values.settings,
        secret,
      });
      return viewOf(connectorOf(kind), row);
    },

    /**
     * Runs the connector's check and keeps what it found: `ok`, or `failing`
     * with the error, redacted. A connection that turns ok wakes what its
     * kind wakes (`wakes`). `NotConnected` when there is no secret to check
     * with.
     */
    check: async (
      projectId: string,
      kind: ConnectorKind,
      ctx: ConnectorContext,
    ): Promise<ConnectionView> => {
      const before = await connections.get(db, projectId, kind);
      const result = await attempt(projectId, kind, ctx);
      const status = result.ok ? "ok" : "failing";
      const row = await connections.record(db, projectId, kind, {
        status,
        error: errorOf(result),
      });
      ctx.log("connection checked", { projectId, kind, status, error: row?.lastError ?? null });
      if (status === "ok" && before?.status !== "ok") {
        for (const work of wakes[kind] ?? []) {
          await queue?.wake(work, projectId);
          ctx.log("connection woke its work", { projectId, kind, work });
        }
      }
      return viewOf(connectorOf(kind), row);
    },

    /**
     * Makes the secret the service's webhook is set to send as its
     * `Authorization` header, replacing any made before, and returns it
     * this once: it is never shown again. The connection needs its key
     * saved first (`NotConnected`).
     */
    makeWebhookSecret: async (projectId: string, kind: ConnectorKind) => {
      const connector = connectorOf(kind);
      if (!connector.webhook) throw new Error(`${kind} takes no webhook`);
      const row = await connections.get(db, projectId, kind);
      if (!row) throw new NotConnected(projectId, kind, "none");
      if (!row.hasSecret) throw new NotConnected(projectId, kind, "no-secret");
      const authorization = randomBytes(32).toString("base64url");
      const sealed = seal(keyring, authorization, webhookOwnerOf(projectId, kind));
      const saved = await connections.saveWebhookSecret(db, projectId, kind, sealed);
      return { connection: viewOf(connector, saved), authorization };
    },

    /**
     * Whether a delivery is the service's: its `Authorization` header is the
     * secret made for the webhook, and anything more its connector checks
     * (a signature) holds. False for a connection without both secrets, or
     * one that won't open; it never throws for a delivery it refuses.
     */
    authorizeDelivery: async (
      projectId: string,
      kind: ConnectorKind,
      delivery: Delivery,
      now = new Date(),
    ): Promise<boolean> => {
      const connector = connectorOf(kind);
      const row = await connections.sealedOf(db, projectId, kind);
      if (!connector.webhook || !row?.secret || !row.webhookSecret) return false;
      try {
        const authorization = open(keyring, row.webhookSecret, webhookOwnerOf(projectId, kind));
        if (!sameText(delivery.headers.get("authorization") ?? "", authorization)) return false;
        const secret = connector.secret.parse(
          JSON.parse(open(keyring, row.secret, ownerOf(projectId, kind))),
        );
        return (await connector.webhook.verify?.(delivery, secret, now)) ?? true;
      } catch (error) {
        if (error instanceof SecretRefused) return false;
        throw error;
      }
    },

    /** Forgets the connection, its secret with it. Undefined when there was none. */
    remove: async (projectId: string, kind: ConnectorKind) => {
      const row = await connections.remove(db, projectId, kind);
      return row && viewOf(connectorOf(kind), undefined);
    },

    /** Every project's connections that are failing: home's "needs you". */
    failing: async (): Promise<FailingConnection[]> =>
      (await connections.withStatus(db, "failing")).map((row) => ({
        kind: row.kind,
        title: connectorOf(row.kind).title,
        project: row.project,
        lastCheckedAt: row.lastCheckedAt,
        lastError: row.lastError,
      })),
  };
};

export type ConnectionStore = ReturnType<typeof connectionStore>;
