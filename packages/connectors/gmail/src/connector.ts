import {
  type CheckReason,
  type ConnectorContext,
  defineConnector,
  failed,
  passed,
  reasonOfStatus,
} from "@piggy/core";
import { z } from "zod";

/** Google's token endpoint: the refresh token in, an access token out (OAuth 2.0 for installed apps). */
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
/** The Gmail API, as the signed-in mailbox (`me`). */
export const GMAIL_URL = "https://gmail.googleapis.com/gmail/v1/users/me";
/** The consent's two scopes: send as the mailbox, and read it. Never modify or delete. */
export const SCOPES = [
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.readonly",
] as const;

export const GmailSettings = z.object({
  address: z.email().trim().toLowerCase().meta({
    title: "Mailbox",
    description:
      "The Workspace address Piggy writes from, on the outreach domain. The check asks Google whose mailbox the key opens, and it must be this one.",
    placeholder: "owner@example.com",
  }),
  displayName: z.string().trim().min(1).max(80).meta({
    title: "Sender's name",
    description: "The name beside the address in From.",
    placeholder: "Tidewise (AI assistant)",
  }),
  signature: z.string().trim().min(1).max(200).meta({
    title: "Signature",
    description: "The footer's first line, under every message.",
    placeholder: "Tidewise's assistant (AI), writing for Tidewise's founder",
  }),
  payer: z.string().trim().min(1).max(120).meta({
    title: "Payer",
    description: 'Who every message is a commercial message from: "A commercial message from …".',
    placeholder: "Example Co.",
  }),
  postalAddress: z.string().trim().min(1).max(300).meta({
    title: "Postal address",
    description:
      "For the footer: a street address, a USPS PO box, or a private mailbox at a USPS-registered mail agency (CAN-SPAM's valid physical postal address).",
    placeholder: "PO Box 100, Austin, TX 78701",
    multiline: true,
  }),
});
export type GmailSettings = z.infer<typeof GmailSettings>;

export const GmailSecret = z.object({
  clientId: z.string().trim().min(1).meta({
    title: "OAuth client id",
    description: "The desktop client's id, ending in .apps.googleusercontent.com.",
  }),
  clientSecret: z.string().trim().min(1).meta({ title: "OAuth client secret" }),
  refreshToken: z.string().trim().min(1).meta({
    title: "Refresh token",
    description: "From the one consent, with the scopes gmail.send and gmail.readonly.",
  }),
});
export type GmailSecret = z.infer<typeof GmailSecret>;

const TokenReply = z.object({ access_token: z.string().min(1) });
const TokenError = z.object({ error: z.string(), error_description: z.string().optional() });
const Profile = z.object({ emailAddress: z.string(), historyId: z.string() });
const GoogleError = z.object({ error: z.object({ message: z.string() }) });

/** The token endpoint says a bad refresh token, client or secret with 400 or 401: refused. */
const tokenReasons: Record<number, CheckReason> = { 400: "refused", 401: "refused" };

/** What the token endpoint gave the mailbox's refresh token: an access token, or why not. */
export type Grant =
  | { ok: true; token: string }
  | { ok: false; reason: CheckReason; message: string };

/**
 * **The mailbox's access token,** the one way Piggy gets one: the refresh
 * token grant (`grant_type=refresh_token`) posted to Google's token
 * endpoint with the client's id and secret. The check asks through it, and
 * so does the outbox.
 */
export const grantToken = async (
  secret: GmailSecret,
  ctx: Pick<ConnectorContext, "fetch" | "signal">,
): Promise<Grant> => {
  const granted = await ctx.fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: secret.clientId,
      client_secret: secret.clientSecret,
      refresh_token: secret.refreshToken,
      grant_type: "refresh_token",
    }),
    signal: ctx.signal,
  });
  if (!granted.ok) {
    const body = TokenError.safeParse(await granted.json().catch(() => undefined));
    const said = body.success
      ? `: ${body.data.error}${body.data.error_description ? ` (${body.data.error_description})` : ""}`
      : "";
    return {
      ok: false,
      reason: tokenReasons[granted.status] ?? reasonOfStatus(granted.status),
      message: `Google refused the mailbox's refresh token, ${granted.status}${said}`,
    };
  }
  const token = TokenReply.safeParse(await granted.json().catch(() => undefined));
  return token.success
    ? { ok: true, token: token.data.access_token }
    : { ok: false, reason: "unexpected", message: "Google's token reply had no access token." };
};

/** What Gmail answered when it said no: its status, and its own message. */
export const messageOf = async (response: Response): Promise<string> => {
  const body = GoogleError.safeParse(await response.json().catch(() => undefined));
  return `Gmail answered ${response.status}${body.success ? `: ${body.data.error.message}` : ""}`;
};

/** The mailbox an access token opens (`users.getProfile`), or why Gmail wouldn't say. */
export type ProfileRead =
  | { ok: true; address: string; historyId: string }
  | { ok: false; reason: CheckReason; message: string };

/** The mailbox the access token opens: `users.getProfile`. */
export const profileOf = async (
  token: string,
  ctx: Pick<ConnectorContext, "fetch" | "signal">,
): Promise<ProfileRead> => {
  const response = await ctx.fetch(`${GMAIL_URL}/profile`, {
    headers: { authorization: `Bearer ${token}` },
    signal: ctx.signal,
  });
  if (!response.ok) {
    return {
      ok: false,
      reason: reasonOfStatus(response.status),
      message: await messageOf(response),
    };
  }
  const profile = Profile.safeParse(await response.json().catch(() => undefined));
  return profile.success
    ? {
        ok: true,
        address: profile.data.emailAddress.toLowerCase(),
        historyId: profile.data.historyId,
      }
    : {
        ok: false,
        reason: "unexpected",
        message: "Gmail answered with something other than a profile.",
      };
};

export const gmail = defineConnector({
  kind: "gmail",
  title: "Gmail",
  summary:
    "The outreach mailbox: Piggy writes to creators from it, one message at a time, and reads their replies.",
  settings: GmailSettings,
  secret: GmailSecret,
  purpose: "service",
  help: [
    {
      text: "Once, in the outreach domain's Google Workspace: make a Google Cloud project, turn on the Gmail API in it, and set its OAuth consent screen to Internal, so it serves only your organization.",
      url: "https://console.cloud.google.com/apis/library/gmail.googleapis.com",
    },
    {
      text: "Make an OAuth client of the type Desktop app. Keep its client id and client secret.",
      url: "https://console.cloud.google.com/apis/credentials",
    },
    {
      text: "Consent once, signed in as the mailbox, with the scopes gmail.send and gmail.readonly; the consent gives the refresh token. Paste the client id, the secret and the refresh token here, and the mailbox's address, name, signature, payer and postal address.",
      url: "https://developers.google.com/identity/protocols/oauth2/native-app",
    },
  ],
  async check({ settings, secret }, ctx) {
    const granted = await grantToken(secret, ctx);
    if (!granted.ok) return failed(granted.reason, granted.message);
    const profile = await profileOf(granted.token, ctx);
    if (!profile.ok) return failed(profile.reason, profile.message);
    return profile.address === settings.address
      ? passed
      : failed(
          "forbidden",
          `The key opens ${profile.address}, not ${settings.address}: consent again signed in as ${settings.address}, or save its address.`,
        );
  },
  recordings: async () => (await import("./recordings.ts")).recordings,
});
