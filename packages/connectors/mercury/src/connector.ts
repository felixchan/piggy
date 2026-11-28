import { defineConnector, failed, passed, reasonOfStatus } from "@piggy/core";
import { z } from "zod";
import { mercuryRecordings } from "./recordings.ts";

/**
 * Mercury's API, version 1, as its documentation read on
 * 2026-10-30. A token made in one environment works only
 * there: the sandbox's never reaches production's, nor the other way.
 */
export const environments = {
  sandbox: { title: "Sandbox", url: "https://api-sandbox.mercury.com/api/v1" },
  production: { title: "Production", url: "https://api.mercury.com/api/v1" },
} as const satisfies Record<string, { title: string; url: string }>;
export type MercuryEnvironment = keyof typeof environments;
export const MercuryEnvironment = z.enum(
  Object.keys(environments) as [MercuryEnvironment, ...MercuryEnvironment[]],
);

/** The names a store's payout arrives under, unless the connection names others. */
export const STORE_NAMES = ["Apple", "Google"] as const;

/** A list typed as one line of text, `Apple, Google`, or kept as the list it was. */
const NameList = z.preprocess(
  (value) =>
    typeof value === "string"
      ? value
          .split(",")
          .map((name) => name.trim())
          .filter((name) => name !== "")
      : value,
  z.array(z.string().min(1).max(80)).min(1).max(10),
);

export const MercurySettings = z.object({
  environment: MercuryEnvironment.default("sandbox").meta({
    title: "Environment",
    description:
      "sandbox or production. Sandbox until the rehearsal is done: its money isn't real, and its token works only there.",
    placeholder: "sandbox",
  }),
  accountId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,64}$/, "letters, digits and - only")
    .meta({
      title: "Account id",
      description:
        "The id of the account creators are paid from: the check finds it among the token's accounts.",
      placeholder: "4f1d2c3b-…",
    }),
  storeNames: NameList.default([...STORE_NAMES]).meta({
    title: "Store names",
    description:
      "What a store's payout is called in Mercury, comma between: the check counts the deposits that carry one.",
    placeholder: "Apple, Google",
  }),
});
export type MercurySettings = z.infer<typeof MercurySettings>;

export const MercurySecret = z.object({
  token: z
    .string()
    .trim()
    .regex(/^secret-token:\S+$/, "Mercury's API token, which begins secret-token:")
    .meta({
      title: "API token",
      description:
        "It begins secret-token:, and all of it is the token. Mercury shows it once, when it is made.",
      placeholder: "secret-token:mercury_…",
    }),
});
export type MercurySecret = z.infer<typeof MercurySecret>;

/** The base of every call, for the connection's environment. */
export const baseOf = (settings: Pick<MercurySettings, "environment">): string =>
  environments[settings.environment].url;

/** The token as Mercury takes it: a bearer token, the whole of it. */
export const authorization = (secret: MercurySecret): string => `Bearer ${secret.token}`;

/** What Mercury says when it refuses: its message, wherever its error body keeps it. */
const MercuryError = z.object({
  errors: z.object({ message: z.string() }).optional(),
  message: z.string().optional(),
});

/** What Mercury said when it refused: its status, and its words. */
export const messageOf = async (response: Response): Promise<string> => {
  const body = MercuryError.safeParse(await response.json().catch(() => undefined));
  const said = body.data?.errors?.message ?? body.data?.message;
  return `Mercury answered ${response.status}${said ? `: ${said}` : ""}`;
};

/** The token's accounts: only their ids. */
const Accounts = z.object({ accounts: z.array(z.object({ id: z.string() })) });

export const mercury = defineConnector({
  kind: "mercury",
  title: "Mercury",
  summary: "Paying creators: their invites and tax forms, each payout, and the stores' deposits.",
  purpose: "service",
  settings: MercurySettings,
  secret: MercurySecret,
  help: [
    {
      text: "For the sandbox, make the token in Mercury's sandbox, which has a dashboard of its own: a production token doesn't work there, nor a sandbox one in production. Mercury's API documentation links to it.",
      url: "https://docs.mercury.com/",
    },
    {
      text: "In Mercury's settings, make an API token named \"Piggy\" with read and write: it makes creators' invites and sends their payouts.",
      url: "https://app.mercury.com/",
    },
    {
      text: "In production, allow the token only from the droplet's address: Mercury sends money by API only from an allowlisted IP.",
    },
    {
      text: "Copy the token. It begins secret-token:, and all of it is the token. Mercury shows it once.",
    },
    {
      text: "The account id is the account creators are paid from: open the account in Mercury, and copy the id from its address or its details.",
    },
    {
      text: "Wires abroad wait in Mercury's approval queue, and must be approved there by a second person on the account, not the one who made the token. Add one before the first creator abroad is paid.",
    },
  ],
  async check({ settings, secret }, ctx) {
    const response = await ctx.fetch(`${baseOf(settings)}/accounts`, {
      headers: { authorization: authorization(secret), accept: "application/json" },
      signal: ctx.signal,
    });
    if (!response.ok) return failed(reasonOfStatus(response.status), await messageOf(response));
    const accounts = Accounts.safeParse(await response.json().catch(() => undefined));
    if (!accounts.success) {
      return failed("unexpected", "Mercury answered with something other than its accounts.");
    }
    return accounts.data.accounts.some((account) => account.id === settings.accountId)
      ? passed
      : failed(
          "missing",
          `The token can't see the account ${settings.accountId}: it sees ${accounts.data.accounts.length} other${accounts.data.accounts.length === 1 ? "" : "s"}.`,
        );
  },
  recordings: mercuryRecordings,
});
