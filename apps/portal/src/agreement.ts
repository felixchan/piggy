import { formatCents, sha256 } from "@piggy/core";
import { type DealTerms, freePeriods, type ProgramSettings } from "@piggy/creators";
import type { FileStatus, PortalDoc } from "./files.ts";

/**
 * **Whether a status may be signed, each a row**: a
 * reviewed agreement always; a draft only where
 * `PIGGY_ALLOW_DRAFT_AGREEMENT=true`, which the Mac's `.env.local` sets
 * and the box never does, so no creator in production signs words no
 * lawyer has read.
 */
export const signable: Record<FileStatus, (allowDraft: boolean) => boolean> = {
  reviewed: () => true,
  draft: (allowDraft) => allowDraft,
};

/** What a signature is: the box ticked, and a name typed. */
export interface Signature {
  agreed: boolean;
  typedName: string;
}

/** Why a signature is refused, in a sentence for the creator; null when it may be kept. */
export const signRefusal = (
  status: FileStatus,
  allowDraft: boolean,
  { agreed, typedName }: Signature,
): string | null => {
  if (!signable[status](allowDraft)) {
    return "This agreement is a draft for a lawyer's review, and it can't be signed yet.";
  }
  if (!agreed) return "Tick “I agree” to sign.";
  if (typedName.trim().length < 2) return "Type your full name to sign.";
  return null;
};

const ordinal = (n: number) =>
  `${n}${["th", "st", "nd", "rd"][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10]}`;

/** What an agreement's `{{field}}` placeholders are filled with: the deal's numbers, in words. */
export const agreementFields = (
  app: string,
  name: string,
  deal: DealTerms,
  program: Pick<ProgramSettings, "holdDays" | "minimumCents" | "payday">,
  currency: string,
): Record<string, string> => ({
  app,
  creator: name,
  share: `${deal.shareBps / 100}%`,
  window: `${deal.windowMonths} months`,
  freePeriod: freePeriods[deal.freePeriod].title,
  fee:
    deal.feeCents === null
      ? "no guaranteed fee"
      : `a guaranteed fee of ${formatCents(deal.feeCents, currency)}`,
  holdDays: `${program.holdDays} days`,
  minimum: formatCents(program.minimumCents, currency),
  payday: `the ${ordinal(program.payday)} of each month`,
});

/** An agreement's text as the creator reads it: every placeholder filled; an unknown one throws. */
export const filled = (doc: PortalDoc, fields: Record<string, string>): string =>
  doc.body.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const value = fields[key];
    if (value === undefined) throw new Error(`the agreement names {{${key}}}, which no deal fills`);
    return value;
  });

/** The hash kept with a signature: of the very text the creator read. */
export const textHash = (text: string): Promise<string> => sha256(text);
