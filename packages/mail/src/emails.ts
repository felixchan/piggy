import { z } from "zod";

/**
 * The email Piggy sends a creator in the app's own name, through the
 * project's `ses` connection (Amazon SES), from the app's own domain and
 * never the outreach domain. What each says is `@piggy/mail`'s.
 */

/** **What an email is, each a row:** its title. */
export const emailKinds = {
  sign_in: { title: "Sign-in link" },
  statement: { title: "Statement" },
  payout_failed: { title: "Payout failed" },
  invitation: { title: "Invitation" },
} as const satisfies Record<string, { title: string }>;
export type EmailKind = keyof typeof emailKinds;
export const emailKindKeys = Object.keys(emailKinds) as [EmailKind, ...EmailKind[]];
export const EmailKind = z.enum(emailKindKeys);

/**
 * An email's life: queued, `sending` while the worker asks SES, then
 * `sent` or `failed`. A `sending` one whose reply was lost is never sent
 * again: it fails, so no email goes twice.
 */
export const emailStatuses = ["queued", "sending", "sent", "failed"] as const;
export type EmailStatus = (typeof emailStatuses)[number];

/** The key an email is queued under: one email per key, ever, so a retry sends nothing twice. */
export const emailKey = (kind: EmailKind, ref: string): string => `${kind}:${ref}`;
