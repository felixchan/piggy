import type { Recording } from "@piggy/core";
import { endpointOf } from "./connector.ts";

/** What every SES recording is, until the rehearsal's first call replaces it. */
export const SES_RECORDED = "shaped from AWS's SESv2 API reference, not yet recorded";

/** The id the recorded `SendEmail` answers with. */
export const RECORDED_MESSAGE_ID = "0100019a3c4e5f60-7a8b9c0d-1e2f-4a5b-8c7d-6e5f4a3b2c1d-000000";

/**
 * The region and the domain the recordings answer for: the app's domain when
 * they were shaped, kept as recorded until the rehearsal replaces them.
 */
export const RECORDED_REGION = "us-east-2";
export const RECORDED_DOMAIN = "example.com";

/** The recorded calls' addresses, made when asked (the connector imports this file). */
const send = () => `${endpointOf(RECORDED_REGION)}/v2/email/outbound-emails`;
const identity = () => `${endpointOf(RECORDED_REGION)}/v2/email/identities/${RECORDED_DOMAIN}`;

const fixture = async (loaded: Promise<{ default: unknown }>) => (await loaded).default;

/** AWS's error type, as SESv2 sends it in its header. */
const errorType = (type: string) => ({
  "x-amzn-errortype": `${type}:http://internal.amazon.com/coral/com.amazonaws.sesv2/`,
});

/**
 * **SES's replies, shaped from AWS's SESv2 API reference, not yet
 * recorded** (`fixtures/README.md`): the domain verified, and an email
 * accepted. The send answers any email, so in fixtures mode every email
 * the worker sends is accepted, and its words are the queued row's.
 */
export const sesRecordings = async (): Promise<Recording[]> => [
  {
    url: identity(),
    body: await fixture(import("../fixtures/identity-verified.json", { with: { type: "json" } })),
  },
  {
    url: send(),
    body: await fixture(import("../fixtures/email-sent.json", { with: { type: "json" } })),
  },
];

/** The domain found, its DKIM records not yet in its DNS. */
export const unverifiedIdentity = async (): Promise<Recording[]> => [
  {
    url: identity(),
    body: await fixture(import("../fixtures/identity-unverified.json", { with: { type: "json" } })),
  },
];

/** A key that may not read the identity: a 403 `AccessDeniedException`. */
export const forbiddenIdentity = async (): Promise<Recording[]> => [
  {
    url: identity(),
    status: 403,
    headers: errorType("AccessDeniedException"),
    body: await fixture(import("../fixtures/error-forbidden.json", { with: { type: "json" } })),
  },
];

/** An email SES refuses: a 400 `MessageRejected`. */
export const rejectedSend = async (): Promise<Recording[]> => [
  {
    url: send(),
    status: 400,
    headers: errorType("MessageRejected"),
    body: await fixture(import("../fixtures/error-rejected.json", { with: { type: "json" } })),
  },
];
