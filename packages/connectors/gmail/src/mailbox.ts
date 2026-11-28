import type { ConnectorContext } from "@piggy/core";
import { z } from "zod";
import { GMAIL_URL, type GmailSecret, grantToken, messageOf, profileOf } from "./connector.ts";
import { base64Url, type GmailMessage, GmailMessageResource, readMessage } from "./message.ts";

/** Gmail said no: its status, and its own words, kept as a failed message's error. */
export class GmailRefused extends Error {
  override readonly name = "GmailRefused";

  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** What history read since a history id: the messages added, and the mailbox's history id now. */
export type HistoryRead = { messageIds: string[]; historyId: string } | { expired: true };

/**
 * **The outbox's mailbox:** the Gmail API calls the worker makes, each
 * through the gentle fetch with the refresh token's access token (granted
 * once, on the first call). Shapes from Google's Gmail API reference
 * (users.getProfile, users.messages.send, users.history.list,
 * users.messages.list, users.messages.get), read 2026-10-30.
 */
export interface Mailbox {
  /** The mailbox's address and its history id now. */
  profile(): Promise<{ address: string; historyId: string }>;
  /** Sends an RFC 2822 message (as `raw`, base64url); a thread's later message names its Gmail thread. */
  send(message: string, threadId: string | null): Promise<{ id: string; threadId: string }>;
  /** The messages added since a history id, every page; `expired` when Google no longer has it (404). */
  history(startHistoryId: string): Promise<HistoryRead>;
  /** The last day's messages, every page: the first read, or one after the history expired. */
  lastDay(): Promise<string[]>;
  /** One message, whole (`format=full`), read for the reply rules. */
  message(id: string): Promise<GmailMessage>;
}

const Sent = z.object({ id: z.string(), threadId: z.string() });
const HistoryPage = z.object({
  history: z
    .array(
      z.object({
        messagesAdded: z
          .array(z.object({ message: z.object({ id: z.string(), threadId: z.string() }) }))
          .default([]),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
  historyId: z.string(),
});
const ListPage = z.object({
  messages: z.array(z.object({ id: z.string(), threadId: z.string() })).default([]),
  nextPageToken: z.string().optional(),
});

/** At most this many pages of a list are read in one go; the next read takes up the rest. */
const MAX_PAGES = 10;

/** The query of the last day's messages, as Gmail's search box takes it. */
export const LAST_DAY = "newer_than:1d";

export const mailboxOf = ({
  secret,
  fetch,
  signal,
}: { secret: GmailSecret } & Pick<ConnectorContext, "fetch" | "signal">): Mailbox => {
  let token: Promise<string> | undefined;
  const tokenOf = () => {
    token ??= grantToken(secret, { fetch, signal }).then((granted) => {
      if (!granted.ok) throw new GmailRefused(0, granted.message);
      return granted.token;
    });
    return token;
  };

  const call = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const response = await fetch(`${GMAIL_URL}${path}`, {
      ...init,
      headers: { ...init.headers, authorization: `Bearer ${await tokenOf()}` },
      signal,
    });
    return response;
  };

  const read = async <T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> => {
    const response = await call(path, init);
    if (!response.ok) throw new GmailRefused(response.status, await messageOf(response));
    return schema.parse(await response.json());
  };

  return {
    profile: async () => {
      const profile = await profileOf(await tokenOf(), { fetch, signal });
      if (!profile.ok) throw new GmailRefused(0, profile.message);
      return { address: profile.address, historyId: profile.historyId };
    },

    send: (message, threadId) => {
      const raw = base64Url(message);
      return read("/messages/send", Sent, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(threadId === null ? { raw } : { raw, threadId }),
      });
    },

    history: async (startHistoryId) => {
      const messageIds: string[] = [];
      let pageToken: string | undefined;
      let historyId = startHistoryId;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = new URLSearchParams({ startHistoryId, historyTypes: "messageAdded" });
        if (pageToken) query.set("pageToken", pageToken);
        const response = await call(`/history?${query}`);
        // "A historyId … outside the available range" answers 404: read the last day instead.
        if (response.status === 404) return { expired: true };
        if (!response.ok) throw new GmailRefused(response.status, await messageOf(response));
        const read = HistoryPage.parse(await response.json());
        for (const entry of read.history) {
          for (const added of entry.messagesAdded) messageIds.push(added.message.id);
        }
        historyId = read.historyId;
        pageToken = read.nextPageToken;
        if (!pageToken) break;
      }
      return { messageIds: [...new Set(messageIds)], historyId };
    },

    lastDay: async () => {
      const ids: string[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query = new URLSearchParams({ q: LAST_DAY, maxResults: "100" });
        if (pageToken) query.set("pageToken", pageToken);
        const listed = await read(`/messages?${query}`, ListPage);
        ids.push(...listed.messages.map((message) => message.id));
        pageToken = listed.nextPageToken;
        if (!pageToken) break;
      }
      return ids;
    },

    message: async (id) =>
      readMessage(
        await read(`/messages/${encodeURIComponent(id)}?format=full`, GmailMessageResource),
      ),
  };
};
