import { defineConnector, failed, passed, reasonOfStatus } from "@piggy/core";
import { AwsClient } from "aws4fetch";
import { z } from "zod";
import { sesRecordings } from "./recordings.ts";

/**
 * Amazon SES's v2 API, from AWS's SESv2 API reference: one
 * endpoint a region, every call signed with Signature V4 by an IAM user's
 * access key. Not yet called live: the recordings are shaped from the
 * reference.
 */
export const endpointOf = (region: string): string => `https://email.${region}.amazonaws.com`;

export const SesSettings = z.object({
  from: z.string().trim().toLowerCase().pipe(z.email()).meta({
    title: "From address",
    description:
      "The address every creator's email comes from, on the app's own domain and never the outreach domain. SES must have the domain verified, its DKIM records in the domain's DNS.",
    placeholder: "hello@example.com",
  }),
  region: z
    .string()
    .trim()
    .regex(/^[a-z]{2}-[a-z]+-\d$/, "an AWS region's code, such as us-east-2")
    .default("us-east-2")
    .meta({
      title: "Region",
      description: "The AWS region the domain is verified in: us-east-2, unless it is another.",
      placeholder: "us-east-2",
    }),
});
export type SesSettings = z.infer<typeof SesSettings>;

export const SesSecret = z.object({
  accessKeyId: z
    .string()
    .trim()
    .regex(/^(AKIA|ASIA)[A-Z0-9]{16}$/, "an access key's id: AKIA and sixteen letters or digits")
    .meta({
      title: "Access key id",
      description:
        "An IAM user's access key, the user allowed only to send from the app's domain. Never the account's own.",
      placeholder: "AKIA…",
    }),
  secretAccessKey: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9/+=]{40}$/, "the access key's secret: forty characters, shown once")
    .meta({
      title: "Secret access key",
      description: "The access key's secret, shown once when the key is made.",
    }),
});
export type SesSecret = z.infer<typeof SesSecret>;

export interface SesCall {
  settings: SesSettings;
  secret: SesSecret;
  fetch: typeof globalThis.fetch;
  signal: AbortSignal;
}

/**
 * **One call to SES, signed:** `aws4fetch` signs the request (Signature
 * V4, the service `ses` in the settings' region), and the given fetch
 * sends it, so the gentle fetch and the recordings see every call.
 */
export const callSes = async (
  { settings, secret, fetch, signal }: SesCall,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<Response> => {
  const aws = new AwsClient({ ...secret, service: "ses", region: settings.region });
  const text = body === undefined ? undefined : JSON.stringify(body);
  const signed = await aws.sign(`${endpointOf(settings.region)}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(text === undefined ? {} : { "content-type": "application/json" }),
    },
    body: text,
  });
  return fetch(signed.url, { method, headers: signed.headers, body: text, signal });
};

/** What SES says when it refuses: its words, under either spelling AWS uses. */
const SesError = z.object({
  __type: z.string().optional(),
  message: z.string().optional(),
  Message: z.string().optional(),
});

/** AWS's error type, bare: `MessageRejected:http://…` and `aws#MessageRejected` are `MessageRejected`. */
const bareType = (type: string): string => type.split(":")[0]?.split("#").at(-1) ?? type;

/** What SES said when it refused: its status, its error type, and its words. */
export const refusalOf = async (
  response: Response,
): Promise<{ type: string | null; message: string }> => {
  const body = SesError.safeParse(await response.json().catch(() => undefined)).data;
  const header = response.headers.get("x-amzn-errortype") ?? body?.__type;
  const type = header ? bareType(header) : null;
  const words = body?.message ?? body?.Message;
  return {
    type,
    message: `SES answered ${response.status}${type ? ` ${type}` : ""}${words ? `: ${words}` : ""}`,
  };
};

/** The domain an address is on: what SES verifies. */
export const domainOf = (address: string): string => address.slice(address.lastIndexOf("@") + 1);

/** The domain's identity: only what the check reads. */
const Identity = z.object({ VerifiedForSendingStatus: z.boolean() });

export const ses = defineConnector({
  kind: "ses",
  title: "Amazon SES",
  summary:
    "The app's own email to its creators: sign-in links, statements and payout notices, from its own domain.",
  purpose: "service",
  settings: SesSettings,
  secret: SesSecret,
  help: [
    {
      text: "In the SES console, under Identities, verify the app's own domain (example.com) with Easy DKIM, and put the DKIM records SES shows into the domain's DNS. Never the outreach domain: that one is Gmail's.",
      url: "https://us-east-2.console.aws.amazon.com/ses/home?region=us-east-2#/identities",
    },
    {
      text: "In IAM, make an access key for a user allowed only to send from that domain (and to read its identity, for the check). Never the account's own key.",
      url: "https://us-east-1.console.aws.amazon.com/iam/home#/users",
    },
    {
      text: "The from address, on the app's domain (hello@example.com), and the region the domain is verified in.",
    },
  ],
  async check({ settings, secret }, ctx) {
    const domain = domainOf(settings.from);
    const response = await callSes(
      { settings, secret, fetch: ctx.fetch, signal: ctx.signal },
      "GET",
      `/v2/email/identities/${encodeURIComponent(domain)}`,
    );
    if (!response.ok) {
      return failed(reasonOfStatus(response.status), (await refusalOf(response)).message);
    }
    const identity = Identity.safeParse(await response.json().catch(() => undefined));
    if (!identity.success) {
      return failed("unexpected", "SES answered with something other than the domain's identity.");
    }
    return identity.data.VerifiedForSendingStatus
      ? passed
      : failed(
          "missing",
          `${domain} is not yet verified for sending in SES: its DKIM records may not be in the domain's DNS yet.`,
        );
  },
  recordings: sesRecordings,
});
