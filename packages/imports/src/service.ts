import { connectors } from "@piggy/connectors";
import {
  type AnyConnector,
  type AnyImporter,
  dayOf,
  type ImportSchedule,
  type ImportTrigger,
  type ImportWindow,
  importScheduleIn,
  type LedgerRow,
  type LedgerSource,
  purposeOf,
} from "@piggy/core";
import {
  type Database,
  enqueueImport,
  type Import,
  imports,
  type ProjectConnection,
  type Queue,
  connections as stored,
} from "@piggy/db";
import { writeImport } from "./write.ts";

/** What decides whether a source can import: its connector, its importer, its connection. */
interface Standing {
  connector: AnyConnector;
  importer: AnyImporter | undefined;
  connection: ProjectConnection | undefined;
}

/** `true`, or the plain sentence of why not. */
type Verdict = true | string;

/**
 * What a source needs before it can import, in order; the first that
 * isn't met is the sentence Run now answers with.
 */
const gates: readonly ((s: Standing) => Verdict)[] = [
  ({ connector, importer }) =>
    importer !== undefined || `Piggy can't import ${connector.title} yet.`,
  ({ connector, connection }) =>
    connection?.hasSecret === true || `Connect ${connector.title} first.`,
  ({ connector, connection }) =>
    connector.settings.safeParse(connection?.settings).success ||
    `${connector.title}'s saved settings no longer fit: save them again.`,
  ({ connector, connection, importer }) =>
    importer?.ready?.(connector.settings.parse(connection?.settings)) ?? true,
];

/** Whether a source can run now, and whether it runs each day: `true`, or why not. */
const verdictsOf = (standing: Standing) => {
  const runnable = gates.reduce<Verdict>(
    (verdict, gate) => (verdict === true ? gate(standing) : verdict),
    true,
  );
  const scheduled: Verdict =
    runnable !== true
      ? runnable
      : standing.connection?.status === "ok" ||
        `It imports each day once ${standing.connector.title}'s check passes.`;
  return { runnable, scheduled };
};

/** Which verdict lets each trigger start an import. A webhook is received, never started. */
const startsWhen = {
  manual: "runnable",
  schedule: "scheduled",
} as const satisfies Partial<Record<ImportTrigger, keyof ReturnType<typeof verdictsOf>>>;
export type StartTrigger = keyof typeof startsWhen;

/** A source of a project, as its Imports row shows it. */
export interface ImportView {
  source: string;
  title: string;
  /** Whether Piggy has an importer for it. */
  importer: boolean;
  /** Whether Run now works: `true`, or the sentence why not. */
  runnable: Verdict;
  /** Whether it imports each day: `true`, or the sentence why not. */
  scheduled: Verdict;
  /** When it imports, while it does. */
  schedule: ImportSchedule | null;
  last: Import | null;
}

export type Started = { ok: true; import: Import } | { ok: false; reason: string };

/** A webhook delivery, received: its import, and what it carried that the ledger doesn't keep. */
export interface Delivered {
  import: Import;
  skipped: string[];
}

/**
 * Whether an import that ended changed the ledger, so what is read from it
 * (the creators' attribution and earnings) is settled again: it succeeded
 * and wrote rows. The webhook's delivery and the worker's import both ask.
 */
export const changedTheLedger = (ended: Pick<Import, "status" | "rowsWritten">): boolean =>
  ended.status === "succeeded" && ended.rowsWritten > 0;

export interface ImportDeps {
  db: Database;
  queue: Pick<Queue, "sendImport" | "syncImport" | "sendSettle">;
  /** The production list, or a test's own. */
  importers: readonly AnyImporter[];
  /** The owner's zone (`PIGGY_TIMEZONE`): the daily import's clock, as each row says it. */
  zone: string;
}

/**
 * A project's imports: what each source can do, starting one, and keeping
 * each connection's daily schedule in step. The api and the worker each
 * make one. It never opens a secret; the worker's import does.
 */
export const importService = ({ db, queue, importers, zone }: ImportDeps) => {
  const importSchedule = importScheduleIn(zone);
  const importerOf = (source: string) => importers.find((i) => i.source === source);
  /** The connectors that are sources: a service, such as a payout provider, is never imported. */
  const sources = connectors.filter((connector) => purposeOf(connector) === "source");

  const standingOf = async (projectId: string, source: string): Promise<Standing | undefined> => {
    const connector = sources.find((each) => each.kind === source);
    return (
      connector && {
        connector,
        importer: importerOf(source),
        connection: await stored.get(db, projectId, source),
      }
    );
  };

  /**
   * Rows a source sent by itself (a webhook): recorded as an import with
   * the `webhook` trigger and written through the one path, then, if they
   * changed the ledger, the project's creators are settled. The window is
   * the day received unless given.
   */
  const receive = async (
    projectId: string,
    source: string,
    rows: AsyncIterable<LedgerRow> | Iterable<LedgerRow>,
    window: ImportWindow = { from: dayOf(new Date()), until: dayOf(new Date()) },
  ): Promise<Import> => {
    const received = await imports.create(db, { projectId, source, window, trigger: "webhook" });
    const ended = await writeImport(db, received, importerOf(source), rows);
    if (changedTheLedger(ended)) await queue.sendSettle(projectId);
    return ended;
  };

  const sync = async (projectId: string, source: string): Promise<boolean> => {
    const standing = await standingOf(projectId, source);
    const scheduled = standing !== undefined && verdictsOf(standing).scheduled === true;
    await queue.syncImport({ projectId, source, scheduled });
    return scheduled;
  };

  return {
    /**
     * Each importer's source as the arithmetic reads it: what it may write,
     * which events its daily import sees, and whether it has ever imported
     * into the project.
     */
    ledgerSources: async (projectId: string): Promise<LedgerSource[]> => {
      const succeeded = new Set(
        (await imports.latestSucceededBySource(db, projectId)).map((row) => row.source),
      );
      return importers.map((importer) => ({
        source: importer.source,
        title: importer.title,
        metrics: importer.metrics,
        events: importer.events,
        dailyEvents: importer.dailyEvents ?? importer.events,
        imported: succeeded.has(importer.source),
      }));
    },

    /** Every source's row for a project (a service, a payout provider or the mailbox, left out): whether it can import, and its latest import. */
    list: async (projectId: string): Promise<ImportView[]> => {
      const rows = new Map((await stored.list(db, projectId)).map((row) => [row.kind, row]));
      const latest = new Map(
        (await imports.latestBySource(db, projectId)).map((row) => [row.source, row]),
      );
      return sources.map((connector) => {
        const standing = {
          connector,
          importer: importerOf(connector.kind),
          connection: rows.get(connector.kind),
        };
        const verdicts = verdictsOf(standing);
        return {
          source: connector.kind,
          title: connector.title,
          importer: standing.importer !== undefined,
          ...verdicts,
          schedule: verdicts.scheduled === true ? importSchedule : null,
          last: latest.get(connector.kind) ?? null,
        };
      });
    },

    /**
     * Queues an import of the importer's window, or says why it can't: Run
     * now needs a runnable source, a schedule's firing a scheduled one.
     */
    start: async (projectId: string, source: string, trigger: StartTrigger): Promise<Started> => {
      const standing = await standingOf(projectId, source);
      if (!standing) return { ok: false, reason: `No source "${source}".` };
      const verdict = verdictsOf(standing)[startsWhen[trigger]];
      if (verdict !== true || !standing.importer) {
        return { ok: false, reason: verdict === true ? "No importer." : verdict };
      }
      const last = await imports.lastSucceeded(db, projectId, source);
      const window = standing.importer.window(new Date(), last);
      return {
        ok: true,
        import: await enqueueImport(db, queue, { projectId, source, window, trigger }),
      };
    },

    receive,

    /** Whether the source's importer reads webhook deliveries (`receive`). */
    takesDeliveries: (source: string): boolean => importerOf(source)?.receive !== undefined,

    /**
     * One webhook delivery's body, read by the source's importer into rows
     * and received as an import of its own. Undefined when the importer
     * takes no deliveries; the importer's `DeliveryRefused` when it can't
     * read the body, before anything is written.
     */
    deliver: async (
      projectId: string,
      source: string,
      body: unknown,
    ): Promise<Delivered | undefined> => {
      const read = importerOf(source)?.receive?.(body);
      return read && { import: await receive(projectId, source, read.rows), skipped: read.skipped };
    },

    /** Keeps one connection's daily schedule in step; whether it is scheduled now. */
    sync,

    /** Keeps every connection's schedule in step: when the worker starts, and the list may have changed. */
    syncAll: async (): Promise<number> => {
      let scheduled = 0;
      for (const row of await stored.all(db)) {
        if (await sync(row.projectId, row.kind)) scheduled += 1;
      }
      return scheduled;
    },
  };
};

export type ImportService = ReturnType<typeof importService>;
