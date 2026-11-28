import { defineConnector, failed, passed, reasonOfStatus } from "@piggy/core";
import { z } from "zod";
import { signedBy } from "./signature.ts";

/** RevenueCat's REST API, version 2. A secret key opens it as a bearer token. */
export const API_URL = "https://api.revenuecat.com/v2";

/** The check: the project's apps, the cheapest call a v2 key can make. */
export const appsUrl = (projectId: string): string =>
  `${API_URL}/projects/${encodeURIComponent(projectId)}/apps`;

export const RevenueCatSettings = z.object({
  projectId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]+$/, "letters, digits, - and _ only")
    .meta({
      title: "Project id",
      description: "In the address of any page of the project: app.revenuecat.com/projects/<id>/…",
      placeholder: "proj1ab2c3d4",
    }),
});
export type RevenueCatSettings = z.infer<typeof RevenueCatSettings>;

export const RevenueCatSecret = z.object({
  apiKey: z
    .string()
    .trim()
    .regex(/^sk_\w+$/, "a v2 secret key, which begins sk_")
    .meta({
      title: "Secret API key (v2)",
      description: "It begins sk_. RevenueCat shows it once, when it is made.",
      placeholder: "sk_…",
    }),
  webhookSigningSecret: z.string().trim().min(1).optional().meta({
    title: "Webhook signing secret",
    description:
      "Only if HMAC signing is on for Piggy's webhook in RevenueCat: every event's signature is then checked with it. Save it with the key.",
  }),
});
export type RevenueCatSecret = z.infer<typeof RevenueCatSecret>;

/** RevenueCat's error body: only what the message reads. */
const RevenueCatError = z.object({ message: z.string() });

/** The project's apps: the shape a working key answers with. */
const AppsList = z.object({ items: z.array(z.object({ id: z.string() })) });

const messageOf = async (response: Response): Promise<string> => {
  const body = RevenueCatError.safeParse(await response.json().catch(() => undefined));
  return `RevenueCat answered ${response.status}${body.success ? `: ${body.data.message}` : ""}`;
};

export const revenueCat = defineConnector({
  kind: "revenuecat",
  title: "RevenueCat",
  summary: "What people pay: trials, subscriptions and revenue, as RevenueCat counts them.",
  settings: RevenueCatSettings,
  secret: RevenueCatSecret,
  help: [
    {
      text: "Open RevenueCat and choose the project. Its id is in the address: app.revenuecat.com/projects/<id>/…",
      url: "https://app.revenuecat.com/",
    },
    {
      text: 'In the project, open Project settings, then API keys, and press "+ New secret API key".',
    },
    {
      text: 'Name it "Piggy", choose API version V2, and give every permission Read only: Piggy reads and never changes anything.',
    },
    {
      text: "Copy the key, which begins sk_. RevenueCat shows it once.",
    },
  ],
  webhook: {
    help: [
      {
        text: "It needs a public address: RevenueCat must reach Piggy over HTTPS. Until Piggy has one, the daily import reads the events instead.",
      },
      {
        text: "In RevenueCat, open the project, choose Integrations in the left menu, then Webhooks, and press Add new configuration.",
        url: "https://app.revenuecat.com/",
      },
      { text: "Name it Piggy, and enter the webhook URL below." },
      {
        text: "Set the authorization header to the value Piggy makes below. RevenueCat sends it with every event, and Piggy refuses an event without it.",
      },
      {
        text: "Send events for production and sandbox purchases, for all of the project's apps, and every kind of event.",
      },
      {
        text: "Optional: turn on HMAC webhook signing, copy its signing secret (RevenueCat shows it once), and save it above with the key.",
      },
    ],
    verify: async (delivery, secret, now) =>
      secret.webhookSigningSecret === undefined ||
      signedBy(delivery, secret.webhookSigningSecret, now),
  },
  async check({ settings, secret }, ctx) {
    const response = await ctx.fetch(appsUrl(settings.projectId), {
      headers: { authorization: `Bearer ${secret.apiKey}` },
      signal: ctx.signal,
    });
    if (!response.ok) return failed(reasonOfStatus(response.status), await messageOf(response));
    const apps = AppsList.safeParse(await response.json().catch(() => undefined));
    return apps.success
      ? passed
      : failed("unexpected", "RevenueCat answered with something other than the project's apps.");
  },
});
