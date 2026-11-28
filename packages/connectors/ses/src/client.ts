import { z } from "zod";
import { callSes, refusalOf, type SesCall } from "./connector.ts";

/** SES refused an email: its HTTP status, AWS's error type, and its words. */
export class SesRefused extends Error {
  override readonly name = "SesRefused";
  constructor(
    readonly status: number,
    readonly type: string | null,
    message: string,
  ) {
    super(message);
  }
}

/** SES answered in a shape the client doesn't know. */
export class SesResponseError extends Error {
  override readonly name = "SesResponseError";
}

/** One email to send: whom to, and its words, plain text first. */
export interface OutgoingEmail {
  /** The name it comes from, beside the settings' address: the app's (Tidewise). */
  fromName: string;
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}

/** What SES answers an email it accepted. */
const Sent = z.object({ MessageId: z.string().min(1) });

/** The name and the address, as one `From`: `"Tidewise" <hello@example.com>`. */
export const fromOf = (name: string, address: string): string =>
  `"${name.replace(/["\\]/g, "")}" <${address}>`;

const utf8 = (data: string) => ({ Data: data, Charset: "UTF-8" });

/**
 * **SES's API, one call:** SESv2 `SendEmail`, `POST
 * /v2/email/outbound-emails`, a simple message from the app's name, to one
 * address. A refusal is `SesRefused`, AWS's error type kept
 * (`MessageRejected`); a body of another shape is `SesResponseError`.
 */
export const sesApi = (call: SesCall) => ({
  send: async (email: OutgoingEmail): Promise<{ messageId: string }> => {
    const response = await callSes(call, "POST", "/v2/email/outbound-emails", {
      FromEmailAddress: fromOf(email.fromName, call.settings.from),
      Destination: { ToAddresses: [email.to] },
      Content: {
        Simple: {
          Subject: utf8(email.subject),
          Body: { Text: utf8(email.textBody), Html: utf8(email.htmlBody) },
        },
      },
    });
    if (!response.ok) {
      const { type, message } = await refusalOf(response);
      throw new SesRefused(response.status, type, message);
    }
    const read = Sent.safeParse(await response.json().catch(() => undefined));
    if (!read.success) {
      throw new SesResponseError(
        `SES answered SendEmail with something else: ${z.prettifyError(read.error)}`,
      );
    }
    return { messageId: read.data.MessageId };
  },
});

export type SesApi = ReturnType<typeof sesApi>;
