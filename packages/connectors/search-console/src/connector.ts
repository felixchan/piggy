import {
  type CheckReason,
  type ConnectorContext,
  defineConnector,
  failed,
  passed,
  reasonOfStatus,
} from "@piggy/core";
import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";

/** Google's token endpoint: a signed assertion in, an access token out. */
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GRANT_TYPE = "urn:ietf:params:oauth:grant-type:jwt-bearer";
/** Read-only: Piggy reads the search numbers and never changes the property. */
export const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
/** An assertion lives an hour at most. */
export const ASSERTION_SECONDS = 60 * 60;

/** The check's second call: every property the service account is a user of. */
export const SITES_URL = "https://searchconsole.googleapis.com/webmasters/v3/sites";

/** A domain property (`sc-domain:example.com`) or a URL prefix (`https://example.com/`). */
const SiteUrl = z
  .string()
  .trim()
  .regex(/^(sc-domain:[a-z0-9.-]+|https?:\/\/\S+\/)$/, "sc-domain:<domain>, or a URL ending in /");

export const SearchConsoleSettings = z.object({
  siteUrl: SiteUrl.meta({
    title: "Property",
    description:
      "As Search Console writes it: sc-domain:example.com for a domain property, or the address with its last / for a URL prefix.",
    placeholder: "sc-domain:example.com",
  }),
});
export type SearchConsoleSettings = z.infer<typeof SearchConsoleSettings>;

/** The fields of Google's JSON key this connector reads. */
export const ServiceAccountKey = z.object({
  type: z.literal("service_account"),
  client_email: z.string().min(1),
  private_key: z.string().min(1),
  private_key_id: z.string().optional(),
});
export type ServiceAccountKey = z.infer<typeof ServiceAccountKey>;

const parseKey = (text: string): ServiceAccountKey | undefined => {
  try {
    return ServiceAccountKey.parse(JSON.parse(text));
  } catch {
    return undefined;
  }
};

export const SearchConsoleSecret = z.object({
  /** The JSON key's whole text, kept as given: it parses again when it is read. */
  serviceAccount: z
    .string()
    .trim()
    .refine((text) => parseKey(text) !== undefined, "the service account's whole JSON key file")
    .meta({
      title: "Service account key (JSON)",
      description: "Open the downloaded .json key in a text editor and paste all of it.",
      multiline: true,
    }),
});
export type SearchConsoleSecret = z.infer<typeof SearchConsoleSecret>;

/** The service account's key, read from the stored text. */
export const serviceAccountOf = (secret: SearchConsoleSecret): ServiceAccountKey | undefined =>
  parseKey(secret.serviceAccount);

/**
 * The assertion of the JWT bearer grant: RS256, signed with the service
 * account's key, from its email, for the token endpoint, read-only.
 */
export const signAssertion = async (
  account: ServiceAccountKey,
  now = Math.floor(Date.now() / 1000),
): Promise<string> =>
  new SignJWT({ scope: SCOPE })
    .setProtectedHeader({
      alg: "RS256",
      typ: "JWT",
      ...(account.private_key_id && { kid: account.private_key_id }),
    })
    .setIssuer(account.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + ASSERTION_SECONDS)
    .sign(await importPKCS8(account.private_key, "RS256"));

const TokenReply = z.object({ access_token: z.string().min(1) });
const TokenError = z.object({ error: z.string(), error_description: z.string().optional() });

/** The token endpoint says a bad grant with 400: the key was refused. */
const tokenReasons: Record<number, CheckReason> = { 400: "refused" };

const SitesReply = z.object({
  siteEntry: z.array(z.object({ siteUrl: z.string(), permissionLevel: z.string() })).default([]),
});

/** A user listed this way may not read the property's numbers. */
const UNVERIFIED = "siteUnverifiedUser";

const GoogleError = z.object({ error: z.object({ message: z.string() }) });

const tokenMessage = async (response: Response) => {
  const body = TokenError.safeParse(await response.json().catch(() => undefined));
  const said = body.success
    ? `: ${body.data.error}${body.data.error_description ? ` (${body.data.error_description})` : ""}`
    : "";
  return `Google refused the service account's grant, ${response.status}${said}`;
};

/** What the token endpoint gave the service account: an access token, or why not. */
export type Grant =
  | { ok: true; token: string; account: ServiceAccountKey }
  | { ok: false; reason: CheckReason; message: string };

/**
 * **The service account's access token,** the one way Piggy gets one: the
 * JWT bearer grant (`signAssertion`) posted to Google's token endpoint. The
 * check asks through it, and so does the importer.
 */
export const grantToken = async (
  secret: SearchConsoleSecret,
  ctx: Pick<ConnectorContext, "fetch" | "signal">,
): Promise<Grant> => {
  const account = serviceAccountOf(secret);
  const assertion = account && (await signAssertion(account).catch(() => undefined));
  if (!account || !assertion) {
    return {
      ok: false,
      reason: "secret",
      message: "The service account's private key can't be read.",
    };
  }
  const granted = await ctx.fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: GRANT_TYPE, assertion }),
    signal: ctx.signal,
  });
  if (!granted.ok) {
    const reason = tokenReasons[granted.status] ?? reasonOfStatus(granted.status);
    return { ok: false, reason, message: await tokenMessage(granted) };
  }
  const token = TokenReply.safeParse(await granted.json().catch(() => undefined));
  return token.success
    ? { ok: true, token: token.data.access_token, account }
    : { ok: false, reason: "unexpected", message: "Google's token reply had no access token." };
};

/** What Search Console answered when it said no: its status, and its own message. */
export const messageOf = async (response: Response): Promise<string> => {
  const body = GoogleError.safeParse(await response.json().catch(() => undefined));
  return `Search Console answered ${response.status}${body.success ? `: ${body.data.error.message}` : ""}`;
};

export const searchConsole = defineConnector({
  kind: "search-console",
  title: "Search Console",
  summary: "What people search on Google before they find the site: queries, clicks and places.",
  settings: SearchConsoleSettings,
  secret: SearchConsoleSecret,
  help: [
    {
      text: "Piggy signs in as a service account, not as you, so nobody has to press Allow. First make, or choose, a Google Cloud project.",
      url: "https://console.cloud.google.com/projectcreate",
    },
    {
      text: "In that project, turn on the Google Search Console API.",
      url: "https://console.cloud.google.com/apis/library/searchconsole.googleapis.com",
    },
    {
      text: 'Make a service account named "piggy". It needs no roles. Then open it, choose Keys, Add key, Create new key, JSON. A .json file downloads.',
      url: "https://console.cloud.google.com/iam-admin/serviceaccounts",
    },
    {
      text: "The property must be verified first: Search Console lets only a verified owner add users, and reads nothing for a property nobody has verified. If it isn't yet, add it in Search Console and follow its steps to verify it (for a domain property, a DNS record).",
      url: "https://search.google.com/search-console/welcome",
    },
    {
      text: "Then add the service account as a user: copy its email from the .json file (client_email, ending in .iam.gserviceaccount.com). In Search Console, open the property, then Settings, then Users and permissions, then Add user. Paste the email, choose Restricted permission, and press Add.",
      url: "https://search.google.com/search-console",
    },
    {
      text: "Paste the whole .json file here, and the property exactly as Search Console writes it: sc-domain:example.com, or the address with its last /.",
    },
  ],
  async check({ settings, secret }, ctx) {
    const granted = await grantToken(secret, ctx);
    if (!granted.ok) return failed(granted.reason, granted.message);
    const { token, account } = granted;

    const sites = await ctx.fetch(SITES_URL, {
      headers: { authorization: `Bearer ${token}` },
      signal: ctx.signal,
    });
    if (!sites.ok) return failed(reasonOfStatus(sites.status), await messageOf(sites));
    const listed = SitesReply.safeParse(await sites.json().catch(() => undefined));
    if (!listed.success) {
      return failed("unexpected", "Search Console answered with something other than its sites.");
    }
    const site = listed.data.siteEntry.find((entry) => entry.siteUrl === settings.siteUrl);
    if (!site) {
      return failed(
        "missing",
        `${settings.siteUrl} is not among the service account's properties: add ${account.client_email} as a user of it in Search Console.`,
      );
    }
    return site.permissionLevel === UNVERIFIED
      ? failed(
          "forbidden",
          `${account.client_email} is listed on ${settings.siteUrl} but not verified as a user.`,
        )
      : passed;
  },
});
