import type { ConnectorContext, Recording } from "@piggy/core";
import { replayFetch } from "@piggy/fetch";
import { describe, expect, it } from "vitest";
import { fromOf, SesRefused, SesResponseError, sesApi } from "./client.ts";
import { SesSecret, SesSettings, ses } from "./connector.ts";
import { fakeSes } from "./fake.ts";
import {
  forbiddenIdentity,
  RECORDED_DOMAIN,
  RECORDED_MESSAGE_ID,
  rejectedSend,
  sesRecordings,
  unverifiedIdentity,
} from "./recordings.ts";

// AWS's own example key, from its documentation: never a real one.
const accessKeyId = "AKIAIOSFODNN7EXAMPLE";
const secret = SesSecret.parse({
  accessKeyId: ` ${accessKeyId} `,
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
});
// The address is on the domain the recordings answer for, so the check finds its recording.
const address = `hello@${RECORDED_DOMAIN}`;
const settings = SesSettings.parse({ from: ` ${address.toUpperCase()} ` });
const signal = new AbortController().signal;

const context = (fetch: typeof globalThis.fetch): ConnectorContext => ({
  fetch,
  signal,
  log: () => {},
});

/** The recordings' fetch, keeping what each request carried. */
const watched = (recordings: readonly Recording[]) => {
  const asked: { method: string; url: string; headers: Headers }[] = [];
  const replies = replayFetch(recordings);
  const fetch = (async (input, init) => {
    asked.push({
      method: init?.method ?? "GET",
      url: String(input),
      headers: new Headers(init?.headers),
    });
    return replies(input, init);
  }) as typeof globalThis.fetch;
  return { asked, fetch };
};

const email = {
  fromName: "Tidewise",
  to: "maya@example.com",
  subject: "Your sign-in link",
  textBody: "Sign in: https://creators.example.com/auth/…",
  htmlBody: "<p>Sign in</p>",
};

describe("the SES connection", () => {
  it("sends from the app's own address, in us-east-2 unless it says otherwise", () => {
    expect(settings).toEqual({ from: address, region: "us-east-2" });
    expect(SesSettings.parse(settings)).toEqual(settings);
    expect(SesSettings.safeParse({ from: "a@b.app", region: "Ohio" }).success).toBe(false);
    expect(secret.accessKeyId).toBe(accessKeyId);
    expect(SesSecret.safeParse({ ...secret, accessKeyId: "AKIA-short" }).success).toBe(false);
    expect(SesSecret.safeParse({ ...secret, secretAccessKey: "short" }).success).toBe(false);
  });

  it("checks the domain with GetEmailIdentity, signed with Signature V4 for the region's host", async () => {
    const { asked, fetch } = watched(await sesRecordings());
    expect(await ses.check({ settings, secret }, context(fetch))).toEqual({ ok: true });
    expect(asked.map((a) => [a.method, a.url])).toEqual([
      ["GET", `https://email.us-east-2.amazonaws.com/v2/email/identities/${RECORDED_DOMAIN}`],
    ]);
    const headers = asked[0]?.headers;
    const date = headers?.get("x-amz-date") ?? "";
    expect(date).toMatch(/^\d{8}T\d{6}Z$/);
    expect(headers?.get("authorization")).toMatch(
      new RegExp(
        `^AWS4-HMAC-SHA256 Credential=${accessKeyId}/${date.slice(0, 8)}/us-east-2/ses/aws4_request, SignedHeaders=[a-z;-]*host[a-z;-]*x-amz-date, Signature=[0-9a-f]{64}$`,
      ),
    );
  });

  it("fails the check while the domain isn't yet verified for sending", async () => {
    const { fetch } = watched(await unverifiedIdentity());
    expect(await ses.check({ settings, secret }, context(fetch))).toEqual({
      ok: false,
      failure: {
        reason: "missing",
        message: `${RECORDED_DOMAIN} is not yet verified for sending in SES: its DKIM records may not be in the domain's DNS yet.`,
      },
    });
  });

  it("fails the check as forbidden when the key may not read the identity", async () => {
    const { fetch } = watched(await forbiddenIdentity());
    const result = await ses.check({ settings, secret }, context(fetch));
    expect(result).toMatchObject({ ok: false, failure: { reason: "forbidden" } });
    expect(!result.ok && result.failure.message).toMatch(
      /^SES answered 403 AccessDeniedException: User: arn:aws:iam::000000000000:user\/piggy-ses is not authorized to perform: ses:GetEmailIdentity/,
    );
  });

  it("fails the check by its status on the fake: a key it doesn't know, a domain it doesn't hold", async () => {
    const stranger = fakeSes({ accessKeyId: "AKIAAAAAAAAAAAAAAAAA" });
    expect(await ses.check({ settings, secret }, context(stranger.fetch))).toEqual({
      ok: false,
      failure: {
        reason: "forbidden",
        message:
          "SES answered 403 UnrecognizedClientException: The security token included in the request is invalid.",
      },
    });
    const elsewhere = fakeSes({ accessKeyId, verified: ["driftwood.example"] });
    expect(await ses.check({ settings, secret }, context(elsewhere.fetch))).toMatchObject({
      ok: false,
      failure: { reason: "missing" },
    });
    const pending = fakeSes({ accessKeyId, verified: [], unverified: [RECORDED_DOMAIN] });
    expect(await ses.check({ settings, secret }, context(pending.fetch))).toMatchObject({
      ok: false,
      failure: { reason: "missing", message: expect.stringContaining("not yet verified") },
    });
  });
});

describe("sending", () => {
  it("posts SendEmail's simple message, the From with the app's name, each part UTF-8", async () => {
    const fake = fakeSes({ accessKeyId });
    const sent = await sesApi({ settings, secret, fetch: fake.fetch, signal }).send(email);
    expect(sent).toEqual({ messageId: "fake-0001" });
    expect(fake.sent).toEqual([
      {
        messageId: "fake-0001",
        FromEmailAddress: `"Tidewise" <${address}>`,
        Destination: { ToAddresses: ["maya@example.com"] },
        Content: {
          Simple: {
            Subject: { Data: "Your sign-in link", Charset: "UTF-8" },
            Body: {
              Text: { Data: email.textBody, Charset: "UTF-8" },
              Html: { Data: email.htmlBody, Charset: "UTF-8" },
            },
          },
        },
      },
    ]);
    expect(fromOf('A "quoted" name', "a@b.app")).toBe('"A quoted name" <a@b.app>');
  });

  it("answers the recorded id in fixtures mode", async () => {
    const { asked, fetch } = watched(await sesRecordings());
    expect(await sesApi({ settings, secret, fetch, signal }).send(email)).toEqual({
      messageId: RECORDED_MESSAGE_ID,
    });
    expect(asked.map((a) => [a.method, a.url])).toEqual([
      ["POST", "https://email.us-east-2.amazonaws.com/v2/email/outbound-emails"],
    ]);
    expect(asked[0]?.headers.get("authorization")).toMatch(/^AWS4-HMAC-SHA256 Credential=/);
  });

  it("throws SES's refusal with AWS's error type, from its header", async () => {
    const { fetch } = watched(await rejectedSend());
    const sending = sesApi({ settings, secret, fetch, signal }).send(email);
    await expect(sending).rejects.toBeInstanceOf(SesRefused);
    await expect(sending).rejects.toMatchObject({
      status: 400,
      type: "MessageRejected",
      message: `SES answered 400 MessageRejected: Email address is not verified. The following identities failed the check in region US-EAST-2: ${address}`,
    });
    const fake = fakeSes({ accessKeyId });
    fake.reject("maya@example.com");
    await expect(
      sesApi({ settings, secret, fetch: fake.fetch, signal }).send(email),
    ).rejects.toMatchObject({ status: 400, type: "MessageRejected" });
    expect(fake.sent).toEqual([]);
  });

  it("reads the error type from the body's __type when the header is missing", async () => {
    const fetch = replayFetch([
      {
        url: "https://email.us-east-2.amazonaws.com/v2/email/outbound-emails",
        status: 400,
        body: { __type: "com.amazonaws.sesv2#BadRequestException", message: "Missing subject." },
      },
    ]);
    await expect(sesApi({ settings, secret, fetch, signal }).send(email)).rejects.toMatchObject({
      type: "BadRequestException",
      message: "SES answered 400 BadRequestException: Missing subject.",
    });
  });

  it("throws SesResponseError for an answer of another shape", async () => {
    const fetch = replayFetch([
      {
        url: "https://email.us-east-2.amazonaws.com/v2/email/outbound-emails",
        body: { Accepted: true },
      },
    ]);
    await expect(sesApi({ settings, secret, fetch, signal }).send(email)).rejects.toBeInstanceOf(
      SesResponseError,
    );
  });
});
