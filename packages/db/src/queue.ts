import { importScheduleIn } from "@piggy/core";
import {
  type JobWithMetadata,
  type MaintenanceOptions,
  PgBoss,
  type QueueOptions,
  type QueuePolicy,
  type SchedulingOptions,
} from "pg-boss";

/**
 * The queue, held in Postgres by pg-boss in its own `pgboss` schema. The api
 * produces jobs and keeps the schedules in step; the worker runs them. Both
 * open it here, so the names and the retry policy exist once.
 */
export const queueNames = {
  /** One job per run: `{ runId }`. */
  run: "run",
  /** One schedule per enabled watch, keyed by the watch's id: `{ watchId }`. */
  fire: "watch-fire",
  /** One job per import: `{ importId }`. */
  import: "import",
  /** One schedule per connection that imports, keyed `<projectId>/<source>`: `{ projectId, source }`. */
  importFire: "import-fire",
  /** A project's offer and its creators' codes made at Apple, oldest first: `{ projectId }`. */
  codesMake: "codes.make",
  /** The codes of ended deals switched off at Apple: `{ projectId }`, or every project daily. */
  codesSweep: "codes.sweep",
  /** A project's attribution and earnings lines brought up to date: `{ projectId }`, or every project hourly. */
  creatorsSettle: "creators.settle",
  /** The rules that make tasks, every project, hourly. */
  rules: "rules.run",
  /** Creators' invites to the payout provider made and read back: `{ projectId }`, or every project hourly. */
  payeesSync: "payees.sync",
  /** The month's batch proposed, on each program's payday: `{ projectId }`, or every project daily. */
  payoutsPropose: "payouts.propose",
  /** A project's approved payouts sent to its payout provider: `{ projectId }`. */
  payoutsSend: "payouts.send",
  /** Payouts not yet final read back from their provider: `{ projectId }`, or every project each 15 minutes. */
  payoutsTrack: "payouts.track",
  /** What is due in the outbox, sent through each project's mailbox, every minute. */
  outreachSend: "outreach.send",
  /** Each mailbox's new messages read and settled: `{ projectId }`, or every project each five minutes. */
  outreachRead: "outreach.read",
  /** A project's queued email sent through its SES: `{ projectId }`, or every project each five minutes. */
  emailsSend: "emails.send",
} as const;

/** Each queue's options, and its policy where it isn't `standard`: set when the queue is made. */
const policies: Record<keyof typeof queueNames, QueueOptions & { policy?: QueuePolicy }> = {
  /** Two retries with exponential backoff; the run fails only after the last. */
  run: { retryLimit: 2, retryDelay: 10, retryBackoff: true, expireInSeconds: 300 },
  /** A firing that fails is not re-fired: the next one comes on schedule. */
  fire: { retryLimit: 0, expireInSeconds: 60 },
  /**
   * An import is not retried: each one asks again for the days before it,
   * so the next day's import covers a failed one. A source walked gently
   * can take minutes.
   */
  import: { retryLimit: 0, expireInSeconds: 1800 },
  importFire: { retryLimit: 0, expireInSeconds: 60 },
  /**
   * One at a time per project, and one waiting (`stately`, keyed by the
   * project): two never ask Apple for the same code at once. Not retried:
   * a refusal leaves the offer or the code failed, and the owner retries it.
   */
  codesMake: { policy: "stately", retryLimit: 0, expireInSeconds: 900 },
  codesSweep: { policy: "stately", retryLimit: 0, expireInSeconds: 900 },
  /** Settling writes once by its keys, so a second run at once writes nothing twice. */
  creatorsSettle: { policy: "stately", retryLimit: 1, retryDelay: 30, expireInSeconds: 600 },
  rules: { retryLimit: 0, expireInSeconds: 600 },
  /** A failed sync is not retried: the next hour's reads what is open again. */
  payeesSync: { policy: "stately", retryLimit: 0, expireInSeconds: 600 },
  /** One batch at a time per project: two never propose the same month. */
  payoutsPropose: { policy: "stately", retryLimit: 0, expireInSeconds: 600 },
  /**
   * One at a time per project. Retried on a lost reply: the payout's own
   * idempotency key makes the retry pay nothing twice (409, read back).
   */
  payoutsSend: {
    policy: "stately",
    retryLimit: 3,
    retryDelay: 60,
    retryBackoff: true,
    expireInSeconds: 600,
  },
  payoutsTrack: { policy: "stately", retryLimit: 0, expireInSeconds: 600 },
  /**
   * One at a time (`stately`): a message is never sent twice at once. Not
   * retried: Gmail's refusal fails the message, and nothing retries it
   * blindly; what wasn't due waits for the next minute.
   */
  outreachSend: { policy: "stately", retryLimit: 0, expireInSeconds: 300 },
  outreachRead: { policy: "stately", retryLimit: 0, expireInSeconds: 300 },
  /**
   * One at a time per project (`stately`), never retried: an email is moved
   * to `sending` before SES is asked, so a lost reply fails it rather
   * than sending it twice.
   */
  emailsSend: { policy: "stately", retryLimit: 0, expireInSeconds: 300 },
};

/** When the creators' schedules fire, in the importer's zone. */
export const creatorSchedules = {
  /** Daily, after the morning's imports. */
  codesSweep: "45 6 * * *",
  creatorsSettle: "5 * * * *",
  rules: "10 * * * *",
  payeesSync: "15 * * * *",
  /** Daily at 09:00: each program's own payday is the day it proposes. */
  payoutsPropose: "0 9 * * *",
  payoutsTrack: "*/15 * * * *",
  outreachSend: "* * * * *",
  outreachRead: "*/5 * * * *",
  /** What a wake missed (SES connected later, say): every five minutes. */
  emailsSend: "*/5 * * * *",
} as const satisfies Partial<Record<keyof typeof queueNames, string>>;

/** The work a project can be woken for: one job per project, one waiting at most. */
export type ProjectWork =
  | "codesMake"
  | "codesSweep"
  | "creatorsSettle"
  | "payeesSync"
  | "payoutsPropose"
  | "payoutsSend"
  | "payoutsTrack"
  | "outreachRead"
  | "emailsSend";

/** A creators' job: one project's, or, from its schedule, every project's. */
export interface ProjectJob {
  projectId?: string;
}

/**
 * How many runs one worker carries at once: the one place the number is set.
 * A run that waits on a host's pace waits inside the gentle fetch, whose
 * buckets the whole process shares, so each host is sent the same number of
 * calls a minute at any number here. What it changes is that a run needing
 * no host, such as packing the keywords, starts beside the runs already
 * waiting rather than behind them. A run waits for at most this many calls
 * ahead of it on one host: sixteen at Apple's slowest pace, ten a minute, is
 * about a minute and a half, well inside a run's five.
 */
export const RUNS_AT_ONCE = 16;

/** What each process does with the queue. Schedules fire only while a worker runs. */
const roles = {
  producer: { schedule: false, supervise: false },
  worker: { schedule: true, supervise: true },
} satisfies Record<string, SchedulingOptions & MaintenanceOptions>;
export type QueueRole = keyof typeof roles;

export interface RunJob {
  runId: string;
  /** 1 for the first attempt. */
  attempt: number;
  /** Whether a failure now is final. */
  lastAttempt: boolean;
  signal: AbortSignal;
}

export interface FireJob {
  watchId: string;
}

export interface ImportJob {
  importId: string;
  signal: AbortSignal;
}

/** A connection that imports: a project's source. */
export interface ImportFireJob {
  projectId: string;
  source: string;
}

/** What a schedule needs to know about a watch. */
export interface Schedulable {
  id: string;
  enabled: boolean;
  cron: string;
  timezone: string;
}

export interface Queue {
  sendRuns: (runIds: readonly string[]) => Promise<void>;
  /** Keeps the watch's one schedule in step with it: there while enabled, gone when not. */
  syncWatch: (watch: Schedulable) => Promise<void>;
  removeWatch: (watchId: string) => Promise<void>;
  scheduleOf: (watchId: string) => Promise<{ cron: string; timezone: string } | null>;
  sendImport: (importId: string) => Promise<void>;
  /** Keeps a connection's one daily import schedule in step: there while it imports, gone when not. */
  syncImport: (connection: ImportFireJob & { scheduled: boolean }) => Promise<void>;
  importScheduleOf: (
    connection: ImportFireJob,
  ) => Promise<{ cron: string; timezone: string } | null>;
  workRuns: (handler: (job: RunJob) => Promise<void>) => Promise<void>;
  workFirings: (handler: (job: FireJob) => Promise<void>) => Promise<void>;
  workImports: (handler: (job: ImportJob) => Promise<void>) => Promise<void>;
  workImportFirings: (handler: (job: ImportFireJob) => Promise<void>) => Promise<void>;
  /** Asks the worker to make a project's offer and codes at Apple. */
  sendCodes: (projectId: string) => Promise<void>;
  /** Asks the worker to switch off a project's ended codes now. */
  sendCodesSweep: (projectId: string) => Promise<void>;
  /** Asks the worker to bring a project's attribution and earnings up to date. */
  sendSettle: (projectId: string) => Promise<void>;
  /** Asks the worker to make and read back a project's invites to its payout provider now. */
  sendPayeesSync: (projectId: string) => Promise<void>;
  /** Asks the worker to propose a project's batch now, whatever the day. */
  sendPropose: (projectId: string) => Promise<void>;
  /** Asks the worker to send a project's approved payouts. */
  sendPayouts: (projectId: string) => Promise<void>;
  /** Asks the worker to read a project's payouts back from its provider now. */
  sendTrack: (projectId: string) => Promise<void>;
  /**
   * Asks the worker for one project's work of a kind, now: the one path
   * every `send…` above takes, and what a connection turning ok wakes.
   */
  wake: (work: ProjectWork, projectId: string) => Promise<void>;
  /**
   * Keeps the creators' schedules: the daily sweep, the hourly settling,
   * rules and invites, the daily batch and the payouts read back, the
   * outbox's minute and its reading.
   */
  scheduleCreators: () => Promise<void>;
  workCodes: (handler: (job: ProjectJob & { projectId: string }) => Promise<void>) => Promise<void>;
  workCodeSweeps: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  workSettles: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  workRules: (handler: () => Promise<void>) => Promise<void>;
  workPayeesSync: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  workProposals: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  workPayouts: (
    handler: (job: ProjectJob & { projectId: string }) => Promise<void>,
  ) => Promise<void>;
  workTracking: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  workOutreachSends: (handler: () => Promise<void>) => Promise<void>;
  workOutreachReads: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  workEmails: (handler: (job: ProjectJob) => Promise<void>) => Promise<void>;
  stop: () => Promise<void>;
}

const importKey = ({ projectId, source }: ImportFireJob) => `${projectId}/${source}`;

/**
 * The queue, as a role opens it. `zone` is the owner's (`PIGGY_TIMEZONE`):
 * the daily imports and the creators' schedules run on its clock.
 */
export const openQueue = async (url: string, role: QueueRole, zone: string): Promise<Queue> => {
  const importSchedule = importScheduleIn(zone);
  const boss = new PgBoss({
    connectionString: url,
    application_name: `piggy-${role}`,
    ...roles[role],
  });
  boss.on("error", (error) => console.error(`[queue:${role}]`, error));
  await boss.start();
  for (const [key, name] of Object.entries(queueNames)) {
    const { policy, ...options } = policies[key as keyof typeof queueNames];
    await boss.createQueue(name, { ...options, policy });
    await boss.updateQueue(name, options);
  }

  /** A job of one project's, or, from its schedule, every project's: taken one at a time. */
  const workProjects = async (name: string, handler: (job: ProjectJob) => Promise<void>) => {
    await boss.work<ProjectJob>(name, { batchSize: 1, pollingIntervalSeconds: 1 }, async (jobs) => {
      for (const job of jobs) await handler(job.data);
    });
  };
  /** One project's work of a kind, asked now: one job waiting per project at most. */
  const wake = async (work: ProjectWork, projectId: string) => {
    await boss.send(queueNames[work], { projectId }, { singletonKey: projectId });
  };

  return {
    sendRuns: async (runIds) => {
      if (runIds.length === 0) return;
      await boss.insert(
        queueNames.run,
        runIds.map((runId) => ({ data: { runId } })),
      );
    },
    syncWatch: (watch) =>
      watch.enabled
        ? boss.schedule(
            queueNames.fire,
            watch.cron,
            { watchId: watch.id },
            { tz: watch.timezone, key: watch.id },
          )
        : boss.unschedule(queueNames.fire, watch.id),
    removeWatch: (watchId) => boss.unschedule(queueNames.fire, watchId),
    scheduleOf: async (watchId) => {
      const schedule = await boss.getSchedule(queueNames.fire, watchId);
      return schedule && { cron: schedule.cron, timezone: schedule.timezone };
    },
    sendImport: async (importId) => {
      await boss.send(queueNames.import, { importId });
    },
    syncImport: ({ projectId, source, scheduled }) =>
      scheduled
        ? boss.schedule(
            queueNames.importFire,
            importSchedule.cron,
            { projectId, source },
            { tz: importSchedule.timezone, key: importKey({ projectId, source }) },
          )
        : boss.unschedule(queueNames.importFire, importKey({ projectId, source })),
    importScheduleOf: async (connection) => {
      const schedule = await boss.getSchedule(queueNames.importFire, importKey(connection));
      return schedule && { cron: schedule.cron, timezone: schedule.timezone };
    },
    workRuns: async (handler) => {
      await boss.work(
        queueNames.run,
        {
          includeMetadata: true,
          batchSize: 1,
          localConcurrency: RUNS_AT_ONCE,
          pollingIntervalSeconds: 1,
        },
        async (jobs: JobWithMetadata<{ runId: string }>[]) => {
          for (const job of jobs) {
            await handler({
              runId: job.data.runId,
              attempt: job.retryCount + 1,
              lastAttempt: job.retryCount >= job.retryLimit,
              signal: job.signal,
            });
          }
        },
      );
    },
    workFirings: async (handler) => {
      await boss.work<FireJob>(queueNames.fire, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) await handler({ watchId: job.data.watchId });
      });
    },
    workImports: async (handler) => {
      await boss.work<{ importId: string }>(
        queueNames.import,
        { batchSize: 1, pollingIntervalSeconds: 1 },
        async (jobs) => {
          for (const job of jobs)
            await handler({ importId: job.data.importId, signal: job.signal });
        },
      );
    },
    workImportFirings: async (handler) => {
      await boss.work<ImportFireJob>(queueNames.importFire, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    },
    sendCodes: (projectId) => wake("codesMake", projectId),
    sendCodesSweep: (projectId) => wake("codesSweep", projectId),
    sendSettle: (projectId) => wake("creatorsSettle", projectId),
    sendPayeesSync: (projectId) => wake("payeesSync", projectId),
    sendPropose: (projectId) => wake("payoutsPropose", projectId),
    sendPayouts: (projectId) => wake("payoutsSend", projectId),
    sendTrack: (projectId) => wake("payoutsTrack", projectId),
    wake,
    scheduleCreators: async () => {
      for (const [key, cron] of Object.entries(creatorSchedules)) {
        const name = queueNames[key as keyof typeof creatorSchedules];
        await boss.schedule(name, cron, {}, { tz: importSchedule.timezone, key: "every-project" });
      }
    },
    workCodes: async (handler) => {
      await boss.work<{ projectId: string }>(
        queueNames.codesMake,
        { batchSize: 1 },
        async (jobs) => {
          for (const job of jobs) await handler(job.data);
        },
      );
    },
    workCodeSweeps: async (handler) => {
      await boss.work<ProjectJob>(queueNames.codesSweep, { batchSize: 1 }, async (jobs) => {
        for (const job of jobs) await handler(job.data);
      });
    },
    workSettles: async (handler) => {
      await boss.work<ProjectJob>(
        queueNames.creatorsSettle,
        { batchSize: 1, pollingIntervalSeconds: 1 },
        async (jobs) => {
          for (const job of jobs) await handler(job.data);
        },
      );
    },
    workRules: async (handler) => {
      await boss.work(queueNames.rules, { batchSize: 1 }, async (jobs) => {
        for (const _ of jobs) await handler();
      });
    },
    workPayeesSync: (handler) => workProjects(queueNames.payeesSync, handler),
    workProposals: (handler) => workProjects(queueNames.payoutsPropose, handler),
    workPayouts: async (handler) => {
      await boss.work<{ projectId: string }>(
        queueNames.payoutsSend,
        { batchSize: 1, pollingIntervalSeconds: 1 },
        async (jobs) => {
          for (const job of jobs) await handler(job.data);
        },
      );
    },
    workTracking: (handler) => workProjects(queueNames.payoutsTrack, handler),
    workOutreachSends: async (handler) => {
      await boss.work(queueNames.outreachSend, { batchSize: 1 }, async (jobs) => {
        for (const _ of jobs) await handler();
      });
    },
    workOutreachReads: (handler) => workProjects(queueNames.outreachRead, handler),
    workEmails: (handler) => workProjects(queueNames.emailsSend, handler),
    stop: () => boss.stop({ graceful: true, timeout: 10_000 }),
  };
};
