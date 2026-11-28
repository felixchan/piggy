import { formatCents, type Theme } from "@piggy/core";
import type { EmailKind } from "./emails.ts";

/**
 * **The app's email to its creators, each kind a template**:
 * plain sentences in blocks, the plain text first, and the same blocks as
 * HTML in the project's theme. Every email is in the app's name (Tidewise),
 * never Piggy's.
 */

/** One block of an email: a paragraph, a link on its own line, a figure, or the small print. */
export type Block =
  | { p: string }
  | { link: { url: string; label: string } }
  | { figure: { label: string; value: string } }
  | { small: string };

export interface Written {
  subject: string;
  blocks: readonly Block[];
}

/** Money as the creator reads it, in the program's currency: $34.00, a refund as −$3.40. */
export const money = (cents: number, currency: string): string => formatCents(cents, currency);

/** A batch's month as words: 2026-10 is October 2026. */
export const monthOf = (period: string): string =>
  new Date(`${period}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** What each kind is given. */
export interface MailData {
  sign_in: { app: string; link: string; minutes: number };
  statement: {
    app: string;
    name: string;
    period: string;
    /** The program's currency: every amount is in it. */
    currency: string;
    amountCents: number;
    paymentsCents: number;
    refundsCents: number;
    lines: number;
    statementUrl: string | null;
  };
  payout_failed: {
    app: string;
    name: string;
    period: string;
    currency: string;
    amountCents: number;
    reason: string;
    homeUrl: string | null;
  };
  invitation: { app: string; name: string; link: string };
}

const signOff = (app: string): Block => ({
  small: `${app}. Reply to this email if anything is wrong.`,
});

/** Each kind's words: one row each. */
export const templates: { [K in EmailKind]: (data: MailData[K]) => Written } = {
  sign_in: ({ app, link, minutes }) => ({
    subject: `Your link to sign in to ${app}`,
    blocks: [
      {
        p: `Here is your link to sign in to your ${app} creator page. It works once, for ${minutes} minutes.`,
      },
      { link: { url: link, label: "Sign in" } },
      {
        p: "If you didn't ask for it, you can ignore this email: no one signs in without the link.",
      },
      signOff(app),
    ],
  }),
  statement: ({
    app,
    name,
    period,
    currency,
    amountCents,
    paymentsCents,
    refundsCents,
    lines,
    statementUrl,
  }) => ({
    subject: `Your ${app} statement for ${monthOf(period)}`,
    blocks: [
      {
        p: `${name}, your payout for ${monthOf(period)} has been sent. It may take a few days to reach your bank.`,
      },
      { figure: { label: "Paid", value: money(amountCents, currency) } },
      { figure: { label: "From subscribers' payments", value: money(paymentsCents, currency) } },
      { figure: { label: "Less refunds", value: money(refundsCents, currency) } },
      { p: `It pays ${lines} line${lines === 1 ? "" : "s"} of your earnings.` },
      ...(statementUrl === null
        ? []
        : [{ link: { url: statementUrl, label: "See the statement" } }]),
      signOff(app),
    ],
  }),
  payout_failed: ({ app, name, period, currency, amountCents, reason, homeUrl }) => ({
    subject: `Your ${app} payout for ${monthOf(period)} didn't go through`,
    blocks: [
      {
        p: `${name}, your payout of ${money(amountCents, currency)} for ${monthOf(period)} didn't go through. ${reason}.`,
      },
      { p: "Nothing you earned is lost: it is paid in the next month's payout." },
      {
        p: "If your bank details have changed, set them again on your page with Change bank details.",
      },
      ...(homeUrl === null ? [] : [{ link: { url: homeUrl, label: "Your page" } }]),
      signOff(app),
    ],
  }),
  invitation: ({ app, name, link }) => ({
    subject: `${app}: your creator page`,
    blocks: [
      {
        p: `${name}, your deal with ${app} is ready. Open your page to read and sign the agreement, then set up your payouts.`,
      },
      { link: { url: link, label: "Open your page" } },
      { p: "The page sends a sign-in link to this address. Only you can open it." },
      signOff(app),
    ],
  }),
};

const textOf = (block: Block): string => {
  if ("p" in block) return block.p;
  if ("link" in block) return `${block.link.label}: ${block.link.url}`;
  if ("figure" in block) return `${block.figure.label}: ${block.figure.value}`;
  return block.small;
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** The theme's value of a token: email clients read no CSS variables, so the values go inline. */
const tokenOf = (theme: Theme, name: string): string => theme.tokens[name] ?? "inherit";

/** One block as HTML, its styles the theme's values. */
const htmlOf = (theme: Theme, block: Block): string => {
  const t = (name: string) => escapeHtml(tokenOf(theme, name));
  const body = `margin:0 0 ${t("--space-4")};font-family:${t("--font-sans")};font-size:${t("--type-body-size")};line-height:${t("--type-body-line")};color:${t("--text")}`;
  if ("p" in block) return `<p style="${body}">${escapeHtml(block.p)}</p>`;
  if ("link" in block) {
    return `<p style="${body}"><a href="${escapeHtml(block.link.url)}" style="display:inline-block;padding:${t("--space-3")} ${t("--space-6")};background:${t("--text")};color:${t("--ground")};text-decoration:none;border-radius:${t("--corner")};font-weight:${t("--weight-medium")}">${escapeHtml(block.link.label)}</a></p><p style="${body};font-size:${t("--type-small-size")};color:${t("--muted")};word-break:break-all">${escapeHtml(block.link.url)}</p>`;
  }
  if ("figure" in block) {
    return `<p style="${body}"><span style="color:${t("--muted")}">${escapeHtml(block.figure.label)}</span><br><span style="font-family:${t("--font-mono")};font-size:${t("--type-lead-size")}">${escapeHtml(block.figure.value)}</span></p>`;
  }
  return `<p style="${body};font-size:${t("--type-small-size")};color:${t("--muted")}">${escapeHtml(block.small)}</p>`;
};

/** An email ready to queue: its subject, its plain text, and the same as HTML in the theme. */
export interface Rendered {
  subject: string;
  textBody: string;
  htmlBody: string;
}

/** **Renders one email** of a kind, in a project's theme: plain text first, then the same blocks as HTML. */
export const render = <K extends EmailKind>(kind: K, data: MailData[K], theme: Theme): Rendered => {
  const { subject, blocks } = templates[kind](data);
  const ground = escapeHtml(tokenOf(theme, "--ground"));
  return {
    subject,
    textBody: `${blocks.map(textOf).join("\n\n")}\n`,
    htmlBody: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:${escapeHtml(tokenOf(theme, "--space-8"))} ${escapeHtml(tokenOf(theme, "--margin"))};background:${ground}"><div style="max-width:${escapeHtml(tokenOf(theme, "--column"))};margin:0 auto">${blocks.map((block) => htmlOf(theme, block)).join("")}</div></body></html>`,
  };
};
