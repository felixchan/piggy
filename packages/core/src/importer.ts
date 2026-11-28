import { z } from "zod";
import type { Connector } from "./connector.ts";
import { addDays, Day, dayOf } from "./day.ts";
import { type CheckedRow, LedgerRow, type SubscriberEventType } from "./ledger.ts";
import { type MetricKey, metrics } from "./metric.ts";
import type { Log, Recording } from "./tool.ts";

export const importStatuses = ["queued", "running", "succeeded", "failed"] as const;
export const ImportStatus = z.enum(importStatuses);
export type ImportStatus = z.infer<typeof ImportStatus>;

/** What began an import: Run now, the daily schedule, or a source's webhook delivery. */
export const importTriggers = ["manual", "schedule", "webhook"] as const;
export const ImportTrigger = z.enum(importTriggers);
export type ImportTrigger = z.infer<typeof ImportTrigger>;

/** Whether an import can still change: the console polls while it can. */
export const importIsActive: Record<ImportStatus, boolean> = {
  queued: true,
  running: true,
  succeeded: false,
  failed: false,
};

/** The days an import asks its source for, both included, in the source's own reporting zone. */
export const ImportWindow = z.object({ from: Day, until: Day });
export type ImportWindow = z.infer<typeof ImportWindow>;

/** When every ready connection imports: daily at 6:30 in the owner's zone, before the watches. */
export const importScheduleIn = (timezone: string) =>
  ({ cron: "30 6 * * *", timezone, label: `Each day at 6:30 in ${timezone}` }) as const;
export type ImportSchedule = ReturnType<typeof importScheduleIn>;

/**
 * The last `days` complete days, again: sources revise their latest days,
 * and re-importing a day replaces it.
 */
export const lastDays =
  (days: number) =>
  (now: Date): ImportWindow => {
    const today = dayOf(now);
    return { from: addDays(today, -days), until: addDays(today, -1) };
  };

/**
 * What one webhook delivery carries for the ledger: its rows, and what it
 * carried that the ledger doesn't keep (a test, a type it has no row for),
 * by the source's own name, for the import's log line.
 */
export interface Received {
  rows: LedgerRow[];
  skipped: string[];
}

/** A delivery's body the importer can't read. The receiver answers 400 and writes nothing. */
export class DeliveryRefused extends Error {
  override readonly name = "DeliveryRefused";
}

/** What an importer is given: its connection opened, and the gentle fetch. */
export interface ImporterContext<S, X> {
  settings: S;
  secret: X;
  fetch: typeof fetch;
  signal: AbortSignal;
  log: Log;
}

/**
 * One source's way into the ledger. It reads its service through
 * `ctx.fetch` and yields rows; it knows nothing of the database. Every row
 * is checked against the registry and against what the importer declared.
 */
export interface Importer<K extends string = string, S = unknown, X = unknown> {
  /** The connector kind whose connection it reads. */
  source: K;
  title: string;
  /** The metrics it may write. */
  metrics: readonly MetricKey[];
  /** The subscriber events it may write. */
  events: readonly SubscriberEventType[];
  /**
   * The currencies its source can report money in (ISO 4217). Empty: it
   * reports no money, so it imports into a project of any currency.
   */
  currencies: readonly string[];
  /**
   * Of `events`, the ones its daily `run` sees; the rest arrive only by
   * `receive`, its webhook. Until the webhook delivers, the arithmetic
   * knows it can't see them. All of `events` when left out.
   */
  dailyEvents?: readonly SubscriberEventType[];
  /** The days to ask for. `defineImporter`'s default: the last 7 days again. */
  window(now: Date, lastSucceeded?: ImportWindow): ImportWindow;
  /** Whether the connection's settings let it run; otherwise a plain sentence of why not. */
  ready?(settings: S): true | string;
  run(window: ImportWindow, ctx: ImporterContext<S, X>): AsyncIterable<LedgerRow>;
  /**
   * One webhook delivery's body, read into rows: present when its source
   * sends events itself (its connector's `webhook`). Throws
   * `DeliveryRefused` on a body it can't read.
   */
  receive?(body: unknown): Received;
  /** Loaded only when replaying; never part of a live import. */
  recordings?: () => Promise<readonly Recording[]>;
}

/**
 * A source the ledger is filled from, as the arithmetic reads it: what its
 * importer declares, its daily events filled in, and whether an import of
 * it has ever succeeded into the project.
 */
export type LedgerSource = Pick<Importer, "source" | "title" | "metrics" | "events"> & {
  dailyEvents: readonly SubscriberEventType[];
  imported: boolean;
};

/** Any importer, whatever its connection's types: what the registry holds. */
export type AnyImporter = Importer;

/** What an importer declares; `window` may be left to the default. */
export type ImporterSpec<S, X> = Omit<Importer<string, S, X>, "source" | "window"> &
  Partial<Pick<Importer<string, S, X>, "window">>;

/**
 * An importer for a connector's connection, typed by that connector's
 * settings and secret. Its `source` is the connector's kind.
 */
export const defineImporter = <
  const K extends string,
  S extends z.ZodObject,
  X extends z.ZodObject,
>(
  connector: Connector<S, X, K>,
  spec: ImporterSpec<z.output<S>, z.output<X>>,
): Importer<K, z.output<S>, z.output<X>> => ({
  window: lastDays(7),
  ...spec,
  source: connector.kind,
});

/**
 * Why an importer can't import into a project of a currency, in one
 * sentence naming both; null when it can: it reports no money, or reports
 * in the project's currency.
 */
export const currencyRefusal = (
  importer: Pick<Importer, "title" | "currencies">,
  currency: string,
): string | null =>
  importer.currencies.length === 0 || importer.currencies.includes(currency)
    ? null
    : `${importer.title} reports money in ${importer.currencies.join(" or ")}, and this project's currency is ${currency}: Piggy doesn't convert between them.`;

/** A row the importer may not write, or that is not a row. The import fails, its batch unwritten. */
export class RowRefused extends Error {
  override readonly name = "RowRefused";
}

/**
 * The check of one importer's rows, against the registry and against what
 * it declared: each row's shape, a metric or event type it named, and only
 * the dims its metric carries. A checked row has its defaults filled.
 */
export const rowCheck = (importer: Pick<Importer, "source" | "metrics" | "events">) => {
  const declared = {
    metrics: new Set<string>(importer.metrics),
    events: new Set<string>(importer.events),
  };
  return (row: unknown): CheckedRow => {
    const parsed = LedgerRow.safeParse(row);
    if (!parsed.success) {
      throw new RowRefused(
        `${importer.source} yielded a row that isn't one: ${parsed.error.message}`,
      );
    }
    const checked = parsed.data;
    if (checked.kind === "event") {
      if (!declared.events.has(checked.type)) {
        throw new RowRefused(`${importer.source} did not declare the event "${checked.type}"`);
      }
      return checked;
    }
    if (!declared.metrics.has(checked.metric)) {
      throw new RowRefused(`${importer.source} did not declare the metric "${checked.metric}"`);
    }
    const allowed = new Set<string>(metrics[checked.metric].dims);
    const stray = Object.keys(checked.dims).filter((dim) => !allowed.has(dim));
    if (stray.length > 0) throw new RowRefused(`${checked.metric} carries no ${stray.join(", ")}`);
    return checked;
  };
};
