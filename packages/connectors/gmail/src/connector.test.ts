import type { ConnectorContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { GMAIL_URL, GmailSecret, GmailSettings, gmail, TOKEN_URL } from "./connector.ts";
import { GmailRefused, mailboxOf } from "./mailbox.ts";
import { base64Url, fromBase64Url, readMessage } from "./message.ts";
import { RECORDED_ADDRESS, recordings } from "./recordings.ts";

const secret = GmailSecret.parse({
  clientId: "1234-abc.apps.googleusercontent.com",
  clientSecret: "GOCSPX-test-secret",
  refreshToken: "1//0g-test-refresh-token",
});
const settings = GmailSettings.parse({
  address: "Outreach@Example.com",
  displayName: "Tidewise (AI assistant)",
  signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
  payer: "Example Co.",
  postalAddress: "PO Box 100, Austin, TX 78701",
});

interface Asked {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

/** Google, by hand: each address answered from the table, in Google's documented shapes. */
const google = (replies: Record<string, { status?: number; body: unknown }[]>) => {
  const asked: Asked[] = [];
  const ctx: ConnectorContext = {
    fetch: async (url, init) => {
      asked.push({
        url: String(url),
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: init?.body ? String(init.body) : "",
      });
      const at = String(url).split("?")[0] ?? "";
      const reply = replies[at]?.shift() ?? { status: 404, body: { error: { message: "none" } } };
      return Response.json(reply.body, { status: reply.status ?? 200 });
    },
    signal: new AbortController().signal,
    log: () => {},
  };
  return { ctx, asked };
};

const granted = { body: { access_token: "ya29.test", expires_in: 3599, token_type: "Bearer" } };
const profile = (emailAddress: string) => ({
  body: { emailAddress, messagesTotal: 12, threadsTotal: 9, historyId: "4242" },
});

describe("the Gmail check", () => {
  it("trades the refresh token for an access token, then asks whose mailbox it opens", async () => {
    const { ctx, asked } = google({
      [TOKEN_URL]: [granted],
      [`${GMAIL_URL}/profile`]: [profile("outreach@example.com")],
    });
    expect(await gmail.check({ settings, secret }, ctx)).toEqual({ ok: true });
    const [grant, read] = asked;
    expect(grant?.method).toBe("POST");
    expect(Object.fromEntries(new URLSearchParams(grant?.body))).toEqual({
      client_id: secret.clientId,
      client_secret: secret.clientSecret,
      refresh_token: secret.refreshToken,
      grant_type: "refresh_token",
    });
    expect(read?.url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/profile");
    expect(read?.headers.get("authorization")).toBe("Bearer ya29.test");
  });

  it("fails when the key opens another mailbox than the settings'", async () => {
    const { ctx } = google({
      [TOKEN_URL]: [granted],
      [`${GMAIL_URL}/profile`]: [profile("someone@gmail.com")],
    });
    expect(await gmail.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: {
        reason: "forbidden",
        message:
          "The key opens someone@gmail.com, not outreach@example.com: consent again signed in as outreach@example.com, or save its address.",
      },
    });
  });

  it("names a refused refresh token, and asks nothing more", async () => {
    const { ctx, asked } = google({
      [TOKEN_URL]: [
        {
          status: 400,
          body: { error: "invalid_grant", error_description: "Token has been expired or revoked." },
        },
      ],
    });
    expect(await gmail.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: {
        reason: "refused",
        message:
          "Google refused the mailbox's refresh token, 400: invalid_grant (Token has been expired or revoked.)",
      },
    });
    expect(asked).toHaveLength(1);
  });

  it("passes on its own recordings, which are marked as shaped from the documentation", async () => {
    const byUrl = new Map(recordings.map((r) => [r.url.split("?")[0], r]));
    const { ctx } = google(
      Object.fromEntries([...byUrl].map(([url, r]) => [url, [{ body: r.body }]])),
    );
    const recorded = GmailSettings.parse({ ...settings, address: RECORDED_ADDRESS });
    expect(await gmail.check({ settings: recorded, secret }, ctx)).toEqual({ ok: true });
    expect(await gmail.recordings?.()).toBe(recordings);
  });

  it("asks once for the scopes it needs, and keeps the help to the owner's three steps", () => {
    expect(gmail.help).toHaveLength(3);
    expect(gmail.help.map((step) => step.text).join(" ")).toMatch(
      /Internal.*Desktop app.*gmail\.send and gmail\.readonly/s,
    );
    expect(GmailSettings.safeParse({ ...settings, postalAddress: "" }).success).toBe(false);
    expect(settings.address).toBe("outreach@example.com");
  });
});

describe("the mailbox", () => {
  it("sends the message as base64url raw, with its Gmail thread for a later message", async () => {
    const { ctx, asked } = google({
      [TOKEN_URL]: [granted],
      [`${GMAIL_URL}/messages/send`]: [
        { body: { id: "m1", threadId: "t1", labelIds: ["SENT"] } },
        { body: { id: "m2", threadId: "t1", labelIds: ["SENT"] } },
      ],
    });
    const mailbox = mailboxOf({ secret, ...ctx });
    expect(await mailbox.send("Subject: Hi\r\n\r\nÉlodie", null)).toEqual({
      id: "m1",
      threadId: "t1",
    });
    expect(await mailbox.send("Subject: Re: Hi\r\n\r\nAgain", "t1")).toEqual({
      id: "m2",
      threadId: "t1",
    });
    const [first, second] = asked.filter((a) => a.url.endsWith("/messages/send"));
    expect(JSON.parse(first?.body ?? "")).toEqual({ raw: base64Url("Subject: Hi\r\n\r\nÉlodie") });
    expect(JSON.parse(second?.body ?? "")).toMatchObject({ threadId: "t1" });
    expect(fromBase64Url(JSON.parse(first?.body ?? "").raw)).toBe("Subject: Hi\r\n\r\nÉlodie");
    // One grant for both.
    expect(asked.filter((a) => a.url === TOKEN_URL)).toHaveLength(1);
  });

  it("throws Gmail's own words when it refuses a send", async () => {
    const { ctx } = google({
      [TOKEN_URL]: [granted],
      [`${GMAIL_URL}/messages/send`]: [
        {
          status: 400,
          body: { error: { code: 400, message: "Invalid To header", status: "INVALID_ARGUMENT" } },
        },
      ],
    });
    const sent = mailboxOf({ secret, ...ctx }).send("x", null);
    await expect(sent).rejects.toThrow(GmailRefused);
    await expect(sent).rejects.toThrow("Gmail answered 400: Invalid To header");
  });

  it("reads history page by page, and says when Google no longer has the history id", async () => {
    const { ctx, asked } = google({
      [TOKEN_URL]: [granted],
      [`${GMAIL_URL}/history`]: [
        {
          body: {
            history: [
              {
                id: "11",
                messagesAdded: [{ message: { id: "a", threadId: "t1", labelIds: ["INBOX"] } }],
              },
            ],
            nextPageToken: "p2",
            historyId: "12",
          },
        },
        {
          body: {
            history: [
              {
                id: "12",
                messages: [{ id: "b", threadId: "t2" }],
                messagesAdded: [{ message: { id: "b", threadId: "t2" } }],
              },
            ],
            historyId: "13",
          },
        },
        { status: 404, body: { error: { code: 404, message: "Requested entity was not found." } } },
      ],
    });
    const mailbox = mailboxOf({ secret, ...ctx });
    expect(await mailbox.history("10")).toEqual({ messageIds: ["a", "b"], historyId: "13" });
    const pages = asked
      .filter((a) => a.url.includes("/history?"))
      .map((a) => new URL(a.url).searchParams);
    expect(
      pages.map((q) => [q.get("startHistoryId"), q.get("historyTypes"), q.get("pageToken")]),
    ).toEqual([
      ["10", "messageAdded", null],
      ["10", "messageAdded", "p2"],
    ]);
    expect(await mailbox.history("1")).toEqual({ expired: true });
  });

  it("lists the last day's messages", async () => {
    const { ctx, asked } = google({
      [TOKEN_URL]: [granted],
      [`${GMAIL_URL}/messages`]: [
        { body: { messages: [{ id: "a", threadId: "t1" }], resultSizeEstimate: 1 } },
      ],
    });
    expect(await mailboxOf({ secret, ...ctx }).lastDay()).toEqual(["a"]);
    expect(new URL(asked.at(-1)?.url ?? "").searchParams.get("q")).toBe("newer_than:1d");
  });
});

const data = (text: string) => base64Url(text);

describe("a message read for the reply rules", () => {
  it("reads a reply: its sender, subject, ids, and its own plain text", () => {
    const read = readMessage({
      id: "r1",
      threadId: "t1",
      labelIds: ["INBOX", "UNREAD"],
      internalDate: "1793638800000",
      payload: {
        mimeType: "multipart/alternative",
        headers: [
          { name: "From", value: "Maya <maya@example.com>" },
          { name: "Subject", value: "Re: Your sunscreen video" },
          { name: "Message-ID", value: "<CAB1@mail.gmail.com>" },
          { name: "In-Reply-To", value: "<pitch-1@tidewise-mail.test>" },
          { name: "References", value: "<pitch-1@tidewise-mail.test>" },
        ],
        body: {},
        parts: [
          {
            mimeType: "text/plain",
            headers: [],
            body: { data: data("Sounds good!\r\n\r\n> Hi Maya") },
            parts: [],
          },
          {
            mimeType: "text/html",
            headers: [],
            body: { data: data("<p>Sounds good!</p>") },
            parts: [],
          },
        ],
      },
    });
    expect(read).toEqual({
      id: "r1",
      threadId: "t1",
      labelIds: ["INBOX", "UNREAD"],
      receivedAt: new Date(1793638800000),
      from: "Maya <maya@example.com>",
      subject: "Re: Your sunscreen video",
      messageId: "<CAB1@mail.gmail.com>",
      references: ["<pitch-1@tidewise-mail.test>"],
      text: "Sounds good!\r\n\r\n> Hi Maya",
      reportType: null,
    });
  });

  it("reads a bounce's report type, and the Message-ID of the message it carries", () => {
    const read = readMessage({
      id: "b1",
      threadId: "t9",
      labelIds: ["INBOX"],
      internalDate: "1793638800000",
      payload: {
        mimeType: "multipart/report",
        headers: [
          { name: "From", value: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>" },
          { name: "Subject", value: "Delivery Status Notification (Failure)" },
          {
            name: "Content-Type",
            value: 'multipart/report; report-type=delivery-status; boundary="x"',
          },
        ],
        body: {},
        parts: [
          {
            mimeType: "text/plain",
            headers: [],
            body: { data: data("Address not found") },
            parts: [],
          },
          {
            mimeType: "message/delivery-status",
            headers: [],
            body: { data: data("Status: 5.1.1") },
            parts: [],
          },
          {
            mimeType: "text/rfc822-headers",
            headers: [],
            body: {
              data: data(
                "From: Tidewise <outreach@example.com>\r\nMessage-ID: <pitch-1@tidewise-mail.test>\r\n",
              ),
            },
            parts: [],
          },
        ],
      },
    });
    expect(read).toMatchObject({
      reportType: "delivery-status",
      references: ["<pitch-1@tidewise-mail.test>"],
      text: "Address not found",
    });
  });

  it("reads an abuse report's message, carried whole, without taking its text as the report's", () => {
    const read = readMessage({
      id: "c1",
      threadId: "t8",
      labelIds: ["INBOX"],
      internalDate: "1793638800000",
      payload: {
        mimeType: "multipart/report",
        headers: [{ name: "Content-Type", value: "multipart/report; report-type=feedback-report" }],
        body: {},
        parts: [
          {
            mimeType: "text/plain",
            headers: [],
            body: { data: data("This is an email abuse report") },
            parts: [],
          },
          {
            mimeType: "message/feedback-report",
            headers: [],
            body: { data: data("Feedback-Type: abuse") },
            parts: [],
          },
          {
            mimeType: "message/rfc822",
            headers: [],
            body: {},
            parts: [
              {
                mimeType: "text/plain",
                headers: [{ name: "Message-ID", value: "<pitch-2@tidewise-mail.test>" }],
                body: { data: data("Reply STOP, or unsubscribe") },
                parts: [],
              },
            ],
          },
        ],
      },
    });
    expect(read).toMatchObject({
      reportType: "feedback-report",
      references: ["<pitch-2@tidewise-mail.test>"],
      text: "This is an email abuse report",
    });
  });
});
