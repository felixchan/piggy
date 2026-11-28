import { base64Url, fromBase64Url, GMAIL_URL, TOKEN_URL } from "@piggy/connector-gmail";

/**
 * **Gmail, faked in memory, for the outbox's tests.** It answers the
 * calls the mailbox makes in the shapes of Google's documentation (OAuth
 * 2.0's token response; the Gmail API reference's users.getProfile,
 * users.messages.send, users.history.list, users.messages.list and
 * users.messages.get, `format=full`), read 2026-10-30. No Workspace exists
 * yet, so none of it was recorded. Every message, sent or delivered, adds
 * a history record; history older than `forgetBefore` answers 404, as
 * Google does for a history id outside the range it keeps.
 */
export interface FakePart {
  mimeType: string;
  headers: { name: string; value: string }[];
  body: { size: number; data?: string };
  parts?: FakePart[];
}

interface Stored {
  id: string;
  threadId: string;
  labelIds: string[];
  historyId: number;
  internalDate: string;
  payload: FakePart;
}

export const fakeGmail = (address: string) => {
  const messages: Stored[] = [];
  const sent: { raw: string; threadId: string | undefined; text: string }[] = [];
  let historyId = 1000;
  let forgetBefore = 0;
  let refuseNextSend: { status: number; message: string } | null = null;
  const calls: string[] = [];

  const add = (message: Omit<Stored, "historyId">) => {
    historyId += 1;
    messages.push({ ...message, historyId });
    return message;
  };

  const json = (body: unknown, status = 200) => Response.json(body, { status });
  const notFound = () =>
    json(
      { error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } },
      404,
    );

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    calls.push(`${request.method} ${url.pathname}`);
    if (request.url === TOKEN_URL) {
      return json({ access_token: "ya29.fake", expires_in: 3599, token_type: "Bearer" });
    }
    const path = url.pathname.replace(new URL(GMAIL_URL).pathname, "");
    if (path === "/profile") {
      return json({
        emailAddress: address,
        messagesTotal: messages.length,
        threadsTotal: 0,
        historyId: String(historyId),
      });
    }
    if (path === "/messages/send" && request.method === "POST") {
      if (refuseNextSend) {
        const refusal = refuseNextSend;
        refuseNextSend = null;
        return json(
          { error: { code: refusal.status, message: refusal.message, status: "INVALID_ARGUMENT" } },
          refusal.status,
        );
      }
      const body = (await request.json()) as { raw: string; threadId?: string };
      const id = `sent${sent.length + 1}`;
      const threadId = body.threadId ?? `thread${sent.length + 1}`;
      sent.push({ raw: body.raw, threadId: body.threadId, text: fromBase64Url(body.raw) });
      add({
        id,
        threadId,
        labelIds: ["SENT"],
        internalDate: String(Date.now()),
        payload: { mimeType: "text/plain", headers: [], body: { size: 0 } },
      });
      return json({ id, threadId, labelIds: ["SENT"] });
    }
    if (path === "/history") {
      const start = Number(url.searchParams.get("startHistoryId"));
      if (start < forgetBefore) return notFound();
      const added = messages.filter((m) => m.historyId > start);
      return json({
        history: added.map((m) => ({
          id: String(m.historyId),
          messages: [{ id: m.id, threadId: m.threadId }],
          messagesAdded: [{ message: { id: m.id, threadId: m.threadId, labelIds: m.labelIds } }],
        })),
        historyId: String(historyId),
      });
    }
    if (path === "/messages") {
      return json({
        messages: messages.map((m) => ({ id: m.id, threadId: m.threadId })),
        resultSizeEstimate: messages.length,
      });
    }
    const one = /^\/messages\/([^/]+)$/.exec(path);
    if (one) {
      const found = messages.find((m) => m.id === decodeURIComponent(one[1] ?? ""));
      if (!found) return notFound();
      const { historyId: at, ...resource } = found;
      return json({ ...resource, historyId: String(at), snippet: "", sizeEstimate: 1000 });
    }
    return notFound();
  };

  return {
    fetch,
    sent,
    calls,
    /** A message that arrives in the mailbox, as Gmail would give it. */
    deliver: (message: { id: string; threadId: string; payload: FakePart }) =>
      add({ ...message, labelIds: ["INBOX", "UNREAD"], internalDate: String(Date.now()) }),
    /** Google forgets history older than now. */
    forgetHistory: () => {
      forgetBefore = historyId + 1;
    },
    refuseNextSend: (status: number, message: string) => {
      refuseNextSend = { status, message };
    },
  };
};

/** A plain-text part, as `format=full` gives it. */
export const plainPart = (text: string): FakePart => ({
  mimeType: "text/plain",
  headers: [{ name: "Content-Type", value: 'text/plain; charset="UTF-8"' }],
  body: { size: text.length, data: base64Url(text) },
});

/** A message's top part, with its headers. */
export const messagePart = (
  headers: Record<string, string>,
  parts: FakePart[],
  mimeType = "multipart/alternative",
): FakePart => ({
  mimeType,
  headers: Object.entries(headers).map(([name, value]) => ({ name, value })),
  body: { size: 0 },
  parts,
});
