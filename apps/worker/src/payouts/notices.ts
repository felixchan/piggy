import { currencyOf } from "@piggy/core";
import { portalUrl } from "@piggy/creators";
import { creators, type Database, emails, type Payout, payouts, projects } from "@piggy/db";

/** What the payouts tell a creator, by email in the app's name, as each settles. */
export interface Notices {
  /** A payout sent: its statement marked sent, and emailed. */
  sent: (payout: Payout) => Promise<void>;
  /** A payout failed, or reversed after it was sent: said plainly, with the provider's word. */
  failed: (payout: Payout, reason: string) => Promise<void>;
}

/**
 * **The payouts' notices**: each email written once by its
 * key (`statement:<id>`, `payout_failed:<id>`) and the worker's
 * `emails.send` woken. A creator with no email is told nothing; their
 * page still shows it.
 */
export const payoutNotices = ({
  db,
  wake,
  now = () => new Date(),
}: {
  db: Database;
  wake: (projectId: string) => Promise<void>;
  now?: () => Date;
}): Notices => {
  const whom = async (payout: Payout) => {
    const project = await projects.byId(db, payout.projectId);
    const creator = project && (await creators.get(db, project.id, payout.creatorId));
    if (!project || !creator) return undefined;
    const program = await creators.program(db, project.id, project.context.countries);
    const page = (path: string) =>
      program.creatorsHost === null ? null : portalUrl(program.creatorsHost, path);
    return { project, creator, page };
  };
  return {
    sent: async (payout) => {
      const statement = await payouts.statementSent(db, payout.id, now());
      const found = await whom(payout);
      if (!statement || !found?.creator.email) return;
      await emails.write(db, {
        project: found.project,
        kind: "statement",
        ref: statement.id,
        creatorId: found.creator.id,
        to: found.creator.email,
        data: {
          app: found.project.name,
          name: found.creator.name,
          period: statement.period,
          currency: currencyOf(found.project.context),
          amountCents: statement.amountCents,
          paymentsCents: statement.paymentsCents,
          refundsCents: statement.refundsCents,
          lines: statement.lines,
          statementUrl: found.page(`/statements/${statement.id}`),
        },
      });
      await wake(payout.projectId);
    },
    failed: async (payout, reason) => {
      const found = await whom(payout);
      if (!found?.creator.email) return;
      await emails.write(db, {
        project: found.project,
        kind: "payout_failed",
        ref: payout.id,
        creatorId: found.creator.id,
        to: found.creator.email,
        data: {
          app: found.project.name,
          name: found.creator.name,
          period: payout.period,
          currency: currencyOf(found.project.context),
          amountCents: payout.amountCents,
          reason,
          homeUrl: found.page("/"),
        },
      });
      await wake(payout.projectId);
    },
  };
};
