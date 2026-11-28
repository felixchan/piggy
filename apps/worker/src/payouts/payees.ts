import type { Log } from "@piggy/core";
import {
  type PayoutAccount,
  type PayoutDeclaration,
  type ProviderInvite,
  type ProviderInviteStatus,
  taxFormExpiresAt,
} from "@piggy/creators";
import { type Database, type Payee, payouts } from "@piggy/db";
import { describeError } from "@piggy/secrets";
import { type PayoutsFor, PROVIDER_TIMEOUT_MS } from "./provider.ts";

export interface PayeeDeps {
  db: Database;
  payoutsFor: PayoutsFor;
  log: Log;
  now?: () => Date;
}

type Open = Awaited<ReturnType<typeof payouts.openInvites>>[number];

/**
 * **A completed invite's recipient:** the one the provider put on the
 * invite, or, where it doesn't say, the recipient whose emails hold the
 * invite's address. Says which way it went.
 */
const recipientOf = async (
  api: PayoutAccount,
  invite: ProviderInvite,
  email: string | null,
): Promise<{ id: string; found: "on the invite" | "by email" } | null> => {
  if (invite.recipientId) return { id: invite.recipientId, found: "on the invite" };
  const address = (invite.contactEmail ?? email)?.toLowerCase();
  if (!address) return null;
  const match = (await api.recipients()).find((recipient) =>
    recipient.emails.some((each) => each.toLowerCase() === address),
  );
  return match ? { id: match.id, found: "by email" } : null;
};

/** What each of the provider's invite statuses means for the payee: one row each. */
const onInvite: Record<
  ProviderInviteStatus,
  (
    deps: { db: Database; log: Log; api: PayoutAccount; provider: PayoutDeclaration; at: Date },
    open: Open,
    invite: ProviderInvite,
  ) => Promise<void>
> = {
  created: async () => {},
  completed: async ({ db, api, provider, log, at: now }, { payee, creator }, invite) => {
    const recipient = await recipientOf(api, invite, creator.email);
    if (!recipient) {
      log("invite completed, recipient not found yet", { payeeId: payee.id, inviteId: invite.id });
      return;
    }
    await payouts.completed(db, payee.id, {
      recipientId: recipient.id,
      taxFormOnFileAt: now,
      taxFormExpiresAt: taxFormExpiresAt(provider, payee.paymentMethod, now),
    });
    log("invite completed", {
      payeeId: payee.id,
      creatorId: creator.id,
      recipient: recipient.found,
    });
  },
  expired: async ({ db }, { payee }) => payouts.inviteClosed(db, payee.id, "expired"),
  declined: async ({ db }, { payee }) => payouts.inviteClosed(db, payee.id, "declined"),
};

/** Makes an asked invite at the provider, its id and link kept at once; or keeps why it couldn't. */
const make = async (
  { db, log }: PayeeDeps,
  api: PayoutAccount,
  { payee, creator }: Open,
): Promise<Payee["inviteId"]> => {
  if (creator.email === null) {
    await payouts.inviteFailed(db, payee.id, `${creator.name} has no email to invite`);
    return null;
  }
  try {
    const made = await api.invite({
      contactEmail: creator.email,
      name: creator.name,
      paymentMethod: payee.paymentMethod,
      sendEmail: payee.sendEmail,
    });
    await payouts.invited(db, payee.id, {
      inviteId: made.id,
      onboardingUrl: made.onboardingUrl,
      status: made.status,
    });
    log("invite made", { payeeId: payee.id, creatorId: creator.id, inviteId: made.id });
    return made.id;
  } catch (error) {
    await payouts.inviteFailed(db, payee.id, describeError(error));
    log("invite not made", { payeeId: payee.id, error: describeError(error) });
    return null;
  }
};

/**
 * **`payees.sync`, hourly, or at once when the owner invites a creator:**
 * each asked invite is made at the program's provider (its tax form
 * required, and `sendEmail` as the payee asked: the provider emails the
 * owner's own invites, never the portal's), and each open invite is read
 * back. A completed one records the recipient and the tax form's time (how
 * long the provider's form stays valid), and closes the creator's
 * `no_tax_form` hold; an expired or declined one closes.
 */
export const syncPayees =
  (deps: PayeeDeps) =>
  async ({ projectId }: { projectId?: string }): Promise<void> => {
    const { db, payoutsFor, log, now = () => new Date() } = deps;
    const projectIds = projectId === undefined ? await payouts.projectsInviting(db) : [projectId];
    for (const id of projectIds) {
      const opened = await payoutsFor(id, AbortSignal.timeout(PROVIDER_TIMEOUT_MS));
      if ("waits" in opened) {
        log("invites wait", { projectId: id, reason: opened.waits });
        continue;
      }
      const { account: api } = opened;
      const provider = opened.provider.declaration;
      for (const open of await payouts.openInvites(db, id)) {
        const inviteId =
          open.payee.inviteStatus === "asked" ? await make(deps, api, open) : open.payee.inviteId;
        if (inviteId === null) continue;
        try {
          const invite = await api.inviteOf(inviteId);
          await onInvite[invite.status]({ db, log, api, provider, at: now() }, open, invite);
        } catch (error) {
          log("invite not read", { payeeId: open.payee.id, error: describeError(error) });
        }
      }
    }
  };
