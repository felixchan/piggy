import { z } from "zod";
import type { ProjectText } from "./project.ts";
import type { Log, Recording } from "./tool.ts";

/**
 * How one field of a connector's settings or secret is shown in the
 * console's form. Declared on the field's schema with zod's `.meta()`, as
 * the last call, so the form and the validation have one source.
 */
export interface FieldMeta {
  title: string;
  description?: string;
  placeholder?: string;
  /** A long text, such as a key file's: a textarea rather than one line. */
  multiline?: boolean;
  /**
   * The project's own field this setting holds too, such as the App Store
   * id. The form starts from the project's value while the setting is
   * empty, and says so when the two differ; nothing is copied unsaved.
   */
  fromProject?: ProjectText;
}

/** One field of a connector's form, read from its schema. */
export interface FormField {
  name: string;
  title: string;
  description?: string;
  placeholder?: string;
  multiline: boolean;
  optional: boolean;
  fromProject?: ProjectText;
}

/** The fields of an object schema, in their order, from each field's `.meta()`. */
export const formFields = (schema: z.ZodObject): FormField[] =>
  Object.entries(schema.shape).map(([name, field]) => {
    const meta = (field as z.ZodType).meta() as FieldMeta | undefined;
    if (!meta?.title) throw new Error(`the field "${name}" has no title in its .meta()`);
    return {
      name,
      title: meta.title,
      description: meta.description,
      placeholder: meta.placeholder,
      multiline: meta.multiline ?? false,
      optional: (field as z.ZodType).safeParse(undefined).success,
      ...(meta.fromProject && { fromProject: meta.fromProject }),
    };
  });

/** One step the owner takes to get a key: said plainly, with the page it happens on. */
export interface HelpStep {
  text: string;
  url?: string;
}

/**
 * What a failed check found wrong, by kind. The message names the detail;
 * the reason says where to look.
 */
export const checkReasons = {
  /** The saved key could not be used: not a key file, not the JSON the service gives. */
  secret: "The saved key can't be read",
  /** The service did not accept the key (401). */
  refused: "The service refused the key",
  /** The key is accepted but may not see this (403). */
  forbidden: "The key can't see this",
  /** What the settings name is not there: a project, an app, a site. */
  missing: "Not found",
  /** The service could not be reached, or asked to wait (429, 5xx). */
  unavailable: "The service is unavailable",
  /** The service answered in a shape the connector doesn't know. */
  unexpected: "An unexpected reply",
} as const;
export type CheckReason = keyof typeof checkReasons;

export interface CheckFailure {
  reason: CheckReason;
  message: string;
}

/** What a check returns: ok, or what is wrong. It never throws for an answer it understood. */
export type CheckResult = { ok: true } | { ok: false; failure: CheckFailure };

export const passed: CheckResult = { ok: true };

export const failed = (reason: CheckReason, message: string): CheckResult => ({
  ok: false,
  failure: { reason, message },
});

/** The reason an HTTP status gives, when a service says no. */
const statusReasons: Record<number, CheckReason> = {
  401: "refused",
  403: "forbidden",
  404: "missing",
  429: "unavailable",
};

export const reasonOfStatus = (status: number): CheckReason =>
  statusReasons[status] ?? (status >= 500 ? "unavailable" : "unexpected");

/** What a check is given. The api passes the gentle fetch, so a check never floods a host. */
export interface ConnectorContext {
  fetch: typeof fetch;
  signal: AbortSignal;
  log: Log;
}

/** One delivery a service sent by itself: its body as it came (a signature covers the bytes), and its headers. */
export interface Delivery {
  body: string;
  headers: Headers;
}

/**
 * A service that sends Piggy what happens as it happens. Piggy makes a
 * secret for the connection, which the service is set to send as its
 * `Authorization` header; a delivery without it is refused before it is
 * read. Switching it on needs a public address.
 */
export interface ConnectorWebhook<X> {
  /**
   * Anything more that proves a delivery is the service's, from the
   * connection's secret: a signature, when one is saved.
   */
  verify?(delivery: Delivery, secret: X, now: Date): Promise<boolean>;
  /** How to switch it on in the service, once Piggy has a public address. */
  help: readonly HelpStep[];
}

/**
 * What a connection is for: a `source` Piggy imports from (App Store
 * Connect, RevenueCat, Search Console), or a `service` Piggy acts through
 * and never imports (a payout provider, which pays creators). Only a source is listed among
 * a project's imports.
 */
export const connectorPurposes = {
  source: { title: "A source Piggy imports from" },
  service: { title: "A service Piggy acts through" },
} as const satisfies Record<string, { title: string }>;
export type ConnectorPurpose = keyof typeof connectorPurposes;

/** A connector's purpose: a source unless it says otherwise. */
export const purposeOf = (connector: { purpose?: ConnectorPurpose }): ConnectorPurpose =>
  connector.purpose ?? "source";

/** A connection as a connector reads it: its settings, and its secret opened. */
export interface Connection<S, X> {
  settings: S;
  secret: X;
}

/**
 * One kind of account Piggy reads for a project: App Store Connect,
 * RevenueCat, Search Console. It declares what it needs (settings, which
 * are not secret, and a secret, which is sealed at rest and never leaves
 * the server), how the owner gets it, and one cheap signed call that proves it
 * works.
 *
 * Both schemas parse their own output again: what is stored is what was
 * parsed, and it is parsed again when it is read.
 */
export interface Connector<
  S extends z.ZodObject,
  X extends z.ZodObject,
  K extends string = string,
> {
  kind: K;
  title: string;
  /** One line, for the connection's card. */
  summary: string;
  /** A `source` unless it says otherwise (`connectorPurposes`). */
  purpose?: ConnectorPurpose;
  settings: S;
  secret: X;
  help: readonly HelpStep[];
  check(
    connection: Connection<z.output<S>, z.output<X>>,
    ctx: ConnectorContext,
  ): Promise<CheckResult>;
  /** Present when the service can send Piggy its events itself. */
  webhook?: ConnectorWebhook<z.output<X>>;
  /**
   * Its service's replies, for `PIGGY_FETCH=fixtures`: what the smoke and
   * a test reach instead of the service, as a tool's recordings are.
   */
  recordings?: () => Promise<readonly Recording[]>;
}

/** Any connector, whatever its settings and secret: what the registry holds. */
export type AnyConnector = Connector<z.ZodObject, z.ZodObject>;

/** What a connector's connection holds once opened: its settings, and its secret. */
export type OpenedOf<C> =
  C extends Connector<infer S, infer X, string> ? Connection<z.output<S>, z.output<X>> : never;

export const defineConnector = <
  const K extends string,
  S extends z.ZodObject,
  X extends z.ZodObject,
>(
  connector: Connector<S, X, K>,
): Connector<S, X, K> => connector;

export const connectionStatuses = ["unchecked", "ok", "failing"] as const;
export const ConnectionStatus = z.enum(connectionStatuses);
export type ConnectionStatus = z.infer<typeof ConnectionStatus>;

/**
 * `PUT /api/projects/:slug/connections/:kind`. Each part is checked by the
 * connector's own schema; leaving out the secret keeps the stored one.
 */
export const SaveConnection = z.object({
  settings: z.record(z.string(), z.unknown()).default({}),
  secret: z.record(z.string(), z.unknown()).optional(),
});
export type SaveConnection = z.infer<typeof SaveConnection>;
