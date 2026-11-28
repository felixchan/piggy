import { endpointOf } from "./connector.ts";

/*
 * **A fake SES, for tests:** an in-memory SESv2 behind a `fetch`, so the
 * real client and its signing are what talk to it. Shaped from AWS's SESv2
 * API reference, not yet recorded: a request not signed with
 * Signature V4 by the fake's key answers 403 (`UnrecognizedClientException`),
 * a domain it doesn't hold 404, and an address it rejects 400
 * (`MessageRejected`). A test can lose a reply after the email is
 * accepted, as a dropped connection would.
 */

/** The `SendEmail` body the client posts, as SESv2 takes it. */
export interface SendEmailBody {
  FromEmailAddress: string;
  Destination: { ToAddresses: string[] };
  Content: {
    Simple: {
      Subject: { Data: string; Charset: string };
      Body: { Text: { Data: string; Charset: string }; Html: { Data: string; Charset: string } };
    };
  };
}

/** One email the fake accepted: its id, and the body as it was posted. */
export interface FakeSent extends SendEmailBody {
  messageId: string;
}

export const fakeSes = ({
  accessKeyId,
  region = "us-east-2",
  verified = ["example.com"],
  unverified = [],
}: {
  accessKeyId: string;
  region?: string;
  /** Domains verified for sending. */
  verified?: readonly string[];
  /** Domains SES holds, not yet verified. */
  unverified?: readonly string[];
}) => {
  const sent: FakeSent[] = [];
  const rejected = new Set<string>();
  let lose = false;
  let n = 0;
  const base = endpointOf(region);
  const error = (type: string, message: string, status: number) =>
    Response.json({ message }, { status, headers: { "x-amzn-errortype": type } });

  const fetch = (async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const signedBy = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/`;
    if (
      url.origin !== base ||
      !headers.get("authorization")?.startsWith(signedBy) ||
      !headers.get("x-amz-date")
    ) {
      return error(
        "UnrecognizedClientException",
        "The security token included in the request is invalid.",
        403,
      );
    }
    const identity = /^\/v2\/email\/identities\/([^/]+)$/.exec(url.pathname)?.[1];
    if (identity && (init?.method ?? "GET") === "GET") {
      const domain = decodeURIComponent(identity);
      if (!verified.includes(domain) && !unverified.includes(domain)) {
        return error("NotFoundException", `Email identity ${domain} does not exist.`, 404);
      }
      return Response.json({
        IdentityType: "DOMAIN",
        VerifiedForSendingStatus: verified.includes(domain),
        VerificationStatus: verified.includes(domain) ? "SUCCESS" : "PENDING",
      });
    }
    if (url.pathname === "/v2/email/outbound-emails" && init?.method === "POST") {
      const body = JSON.parse(String(init.body)) as SendEmailBody;
      const to = body.Destination.ToAddresses.find((a) => rejected.has(a.toLowerCase()));
      if (to) return error("MessageRejected", `Email address is not verified: ${to}.`, 400);
      n += 1;
      const messageId = `fake-${String(n).padStart(4, "0")}`;
      sent.push({ messageId, ...body });
      if (lose) {
        lose = false;
        throw new TypeError("fetch failed: the reply was lost");
      }
      return Response.json({ MessageId: messageId });
    }
    return error("NotFoundException", `no route ${url.pathname}`, 404);
  }) as typeof globalThis.fetch;

  return {
    fetch,
    /** Every email accepted, in order. */
    sent,
    /** Rejects an address: SES refuses to send to it. */
    reject: (address: string) => rejected.add(address.toLowerCase()),
    /** The next accepted email's reply is lost. */
    loseNextReply: () => {
      lose = true;
    },
    base,
  };
};
