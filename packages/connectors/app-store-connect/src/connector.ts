import { AppStoreId, defineConnector, failed, passed, reasonOfStatus } from "@piggy/core";
import { importPKCS8, SignJWT } from "jose";
import { z } from "zod";

/** The App Store Connect API. A token signed by the team's key opens it. */
export const API_URL = "https://api.appstoreconnect.apple.com";

/** The check: the cheapest signed call, one app of the team's list. */
export const APPS_URL = `${API_URL}/v1/apps?limit=1`;

/** Every token names this audience, and lives at most twenty minutes. */
export const AUDIENCE = "appstoreconnect-v1";
export const TOKEN_SECONDS = 20 * 60;

export const AppStoreConnectSettings = z.object({
  issuerId: z.guid("the issuer id is a UUID, as shown above the keys").meta({
    title: "Issuer id",
    description: "Above the table of keys, on the App Store Connect API page.",
    placeholder: "57246542-96fe-1a63-e053-0824d011072a",
  }),
  keyId: z
    .string()
    .trim()
    .regex(/^[A-Z0-9]{10}$/, "ten capital letters and digits")
    .meta({ title: "Key id", description: "In the key's row.", placeholder: "2X9R4HXF34" }),
  appId: AppStoreId.optional().meta({
    title: "App id",
    description:
      "The app's Apple ID, digits only. Leave it empty until the app exists: nothing imports until it is set.",
    placeholder: "6450000000",
    fromProject: "appStoreId",
  }),
  providerToken: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]+$/, "letters and digits only")
    .optional()
    .meta({
      title: "Provider token",
      description:
        "The pt= of a campaign link, the same for every link of the account. It isn't secret. App Store Connect gives it with the first campaign link, once the app has analytics: until then the project's links go without it.",
      placeholder: "118000000",
    }),
  vendorNumber: z.string().trim().regex(/^\d+$/, "digits only").optional().meta({
    title: "Vendor number",
    description:
      "For Sales and Trends, where Piggy reads Apple's Subscription Offer Redemption report: each creator's code checked against Apple's count. Top left of Payments and Financial Reports.",
    placeholder: "85000000",
  }),
});
export type AppStoreConnectSettings = z.infer<typeof AppStoreConnectSettings>;

export const PRIVATE_KEY = /^-----BEGIN PRIVATE KEY-----\s[\s\S]+\s-----END PRIVATE KEY-----$/;

export const AppStoreConnectSecret = z.object({
  privateKey: z
    .string()
    .trim()
    .regex(PRIVATE_KEY, "the whole .p8 file, from -----BEGIN PRIVATE KEY----- to its END line")
    .meta({
      title: "Private key (.p8)",
      description: "Open the downloaded AuthKey_….p8 in a text editor and paste all of it.",
      multiline: true,
    }),
});
export type AppStoreConnectSecret = z.infer<typeof AppStoreConnectSecret>;

/** Apple's error body: only what the message reads. */
const AppleErrors = z.object({
  errors: z.array(z.object({ title: z.string(), detail: z.string().optional() })).min(1),
});

/** One app of the list, or none: the shape a working key answers with. */
const AppsPage = z.object({ data: z.array(z.object({ id: z.string() })) });

/**
 * The token App Store Connect takes: ES256, the key's id as `kid`, the
 * issuer as `iss`, `aud: appstoreconnect-v1`, twenty minutes.
 */
export const signToken = async (
  settings: Pick<AppStoreConnectSettings, "issuerId" | "keyId">,
  secret: AppStoreConnectSecret,
  now = Math.floor(Date.now() / 1000),
): Promise<string> =>
  new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: settings.keyId, typ: "JWT" })
    .setIssuer(settings.issuerId)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + TOKEN_SECONDS)
    .sign(await importPKCS8(secret.privateKey, "ES256"));

/** What Apple said when it refused: its status, and its first error's words. */
export const messageOf = async (response: Response): Promise<string> => {
  const body = AppleErrors.safeParse(await response.json().catch(() => undefined));
  const first = body.data?.errors[0];
  const said = first ? `: ${first.title}${first.detail ? ` ${first.detail}` : ""}` : "";
  return `App Store Connect answered ${response.status}${said}`;
};

export const appStoreConnect = defineConnector({
  kind: "app-store-connect",
  title: "App Store Connect",
  summary: "Apple's own numbers for the app: downloads, sales and the store's analytics.",
  settings: AppStoreConnectSettings,
  secret: AppStoreConnectSecret,
  help: [
    {
      text: "Open App Store Connect, then Users and Access, then Integrations, then App Store Connect API. The first time, the Account Holder requests access there.",
      url: "https://appstoreconnect.apple.com/access/integrations/api",
    },
    {
      text: 'Under Team Keys, press +, name the key "Piggy", and give it the Sales access. It lists and downloads the analytics reports, and can change nothing. Finance can read them too.',
    },
    {
      text: "Only an Admin key can start the reports, once: Apple makes none until they are asked for. So the first time, save an Admin key here and press Run now under Imports, then save the Sales key again. If an import says App Store Connect refused to start the reports, the key that asked wasn't an Admin key.",
      url: "https://developer.apple.com/documentation/appstoreconnectapi/downloading-analytics-reports",
    },
    {
      text: "The creator program needs more: making its offer, and each creator's code inside it, takes a key with the App Manager or Admin role.",
    },
    {
      text: "Copy the Issuer ID shown above the table, and the Key ID in the new key's row.",
    },
    {
      text: "Download the key. Apple lets you download it only once: keep the .p8 file somewhere safe, then open it in a text editor and paste all of it here.",
    },
    {
      text: "The vendor number is for Sales and Trends, where Piggy reads Apple's daily count of each creator's code. Copy it from the top left of Payments and Financial Reports. Until it is set, the codes aren't checked against Apple's count.",
      url: "https://appstoreconnect.apple.com/itc/payments_and_financial_reports",
    },
    {
      text: "The app id is the app's Apple ID, under General, then App Information, once the app exists. Nothing imports until it is set.",
      url: "https://appstoreconnect.apple.com/apps",
    },
    {
      text: "The provider token is for the project's links. Once the app has analytics, open the app, then Analytics, then Acquisition, then Campaigns, and press + to make one campaign link. Copy the number after pt= in it. Leave it empty until then.",
      url: "https://appstoreconnect.apple.com/apps",
    },
  ],
  async check({ settings, secret }, ctx) {
    const token = await signToken(settings, secret).catch(() => undefined);
    if (!token) return failed("secret", "The private key can't be read as a .p8 key.");
    const response = await ctx.fetch(APPS_URL, {
      headers: { authorization: `Bearer ${token}` },
      signal: ctx.signal,
    });
    if (!response.ok) return failed(reasonOfStatus(response.status), await messageOf(response));
    const page = AppsPage.safeParse(await response.json().catch(() => undefined));
    return page.success
      ? passed
      : failed("unexpected", "App Store Connect answered with something other than its app list.");
  },
});
