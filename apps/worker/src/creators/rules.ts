import { getPayoutProvider } from "@piggy/connectors";
import { dayOf, type Log } from "@piggy/core";
import { taxFormOf, taxFormRowOf } from "@piggy/creators";
import { creators, type Database, outreach, payouts, posts, projects, tasks } from "@piggy/db";
import { postCheckTimes, type ScheduledRuleKey, taskRules } from "@piggy/door";
import { followUpWait } from "@piggy/outreach";

const DAY_MS = 86_400_000;

/** What a rule's run made: how many tasks were new. */
type RuleRun = (db: Database, now: Date) => Promise<number>;

/**
 * **The rules the schedule runs, each its runner:** keyed by core's
 * scheduled `taskRules`, so every one there has one here (`answer` is made
 * by the mailbox's reading). A rule runs over the projects whose program
 * is on.
 */
const runners: Record<ScheduledRuleKey, RuleRun> = {
  /**
   * For each post, the latest check time that has come (core's
   * `postCheckTimes`): its task, made once. A run that comes late makes
   * the latest check, not every one it missed.
   */
  check_post: async (db, now) => {
    const rule = taskRules.check_post;
    let made = 0;
    for (const post of await posts.watched(db, await creators.enabledProjects(db))) {
      const postedAt = new Date(`${post.postedOn}T00:00:00Z`);
      const due = postCheckTimes(postedAt, post.dealEndedAt, now).at(-1);
      if (due === undefined) continue;
      const days = Math.round((due.getTime() - postedAt.getTime()) / DAY_MS);
      const task = await tasks.createOnce(db, {
        projectId: post.projectId,
        kind: rule.kind,
        title: `Check ${post.creatorName}'s post, ${days} days on`,
        body: `${post.url}\nDoes it carry its disclosure, and are its claims ones the playbook allows? Record it with posts.check.`,
        payload: { post: post.id },
        assignee: null,
        dueAt: due,
        createdBy: "check_post",
        ruleKey: `check_post:${post.id}:${due.toISOString()}`,
      });
      if (task) made += 1;
    }
    return made;
  },
  /**
   * For each thread with no reply, nothing queued and Piggy's last
   * message sent: once the program's wait for its next follow-up has
   * passed, and while it is under `maxFollowUps`, a `follow_up` task,
   * made once per follow-up.
   */
  follow_up: async (db, now) => {
    const rule = taskRules.follow_up;
    let made = 0;
    for (const projectId of await creators.enabledProjects(db)) {
      const program = await creators.program(db, projectId, []);
      for (const row of await outreach.waitingForReply(db, [projectId])) {
        if (row.followUps >= program.maxFollowUps) continue;
        const days = followUpWait(program.followUpDays, row.followUps);
        const due = new Date(new Date(row.lastSentAt).getTime() + days * DAY_MS);
        if (now < due) continue;
        const next = row.followUps + 1;
        const task = await tasks.createOnce(db, {
          projectId,
          kind: rule.kind,
          title: `Follow up with ${row.creatorName}, ${next} of ${program.maxFollowUps}`,
          body: `Piggy's last message to ${row.creatorName} went ${days} days ago, and they haven't replied. Read the thread (outreach.thread), then write follow-up ${next} with outreach.send (kind follow_up), short and plain; or leave it.`,
          payload: { thread: row.thread.id },
          assignee: null,
          dueAt: due,
          createdBy: "follow_up",
          ruleKey: `follow_up:${row.thread.id}:${next}`,
        });
        if (task) made += 1;
      }
    }
    return made;
  },
  /**
   * For each payee whose tax form runs out within `daysBefore` days: a task, made once, to send them a fresh invite to
   * the program's provider, due that many days before it runs out.
   */
  renew_tax_form: async (db, now) => {
    const rule = taskRules.renew_tax_form;
    let made = 0;
    const before = new Date(now.getTime() + rule.daysBefore * DAY_MS);
    for (const { payee, creator } of await payouts.expiring(db, before)) {
      const expiresAt = payee.taxFormExpiresAt;
      const project = await projects.byId(db, creator.projectId);
      if (expiresAt === null || !project) continue;
      const program = await creators.program(db, project.id, project.context.countries);
      const provider = getPayoutProvider(program.payoutProvider)?.declaration;
      if (!provider) continue;
      const form = taxFormRowOf(provider, taxFormOf(provider, payee.paymentMethod)).title;
      const task = await tasks.createOnce(db, {
        projectId: creator.projectId,
        kind: rule.kind,
        title: `Renew ${creator.name}'s ${form}`,
        body: `${creator.name}'s ${form} runs out on ${dayOf(expiresAt)}. Ask the owner to send a fresh ${provider.title} invite from their page (Invite to ${provider.title}): ${provider.title} collects a new form, and their payouts aren't held.`,
        payload: { creator: creator.id },
        assignee: null,
        dueAt: new Date(expiresAt.getTime() - rule.daysBefore * DAY_MS),
        createdBy: "renew_tax_form",
        ruleKey: `renew_tax_form:${payee.id}:${expiresAt.toISOString()}`,
      });
      if (task) made += 1;
    }
    return made;
  },
};

/** **`rules.run`, hourly:** every rule, each task made once by its key. */
export const runRules =
  ({ db, log, now = () => new Date() }: { db: Database; log: Log; now?: () => Date }) =>
  async (): Promise<void> => {
    for (const [rule, run] of Object.entries(runners)) {
      const made = await run(db, now());
      if (made > 0) log("rule made tasks", { rule, made });
    }
  };
