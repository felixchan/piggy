import type { Recording } from "@piggy/core";
import { GMAIL_URL, TOKEN_URL } from "./connector.ts";
import { LAST_DAY } from "./mailbox.ts";

/** The mailbox the recordings answer as. */
export const RECORDED_ADDRESS = "outreach@example.com";
export const RECORDED_TOKEN = "ya29.recorded-gmail-token";
export const RECORDED_HISTORY_ID = "100000";

/**
 * **A quiet mailbox, for `PIGGY_FETCH=fixtures`.** No Workspace exists
 * yet, so nothing here was recorded: each reply is written by hand in the
 * shape of Google's documentation (OAuth 2.0's token response; the Gmail
 * API reference's users.getProfile, users.messages.send, users.messages.list
 * and users.history.list), read 2026-10-30. The check passes for
 * `RECORDED_ADDRESS`; a send is taken; nothing has come back.
 */
export const recordings: readonly Recording[] = [
  {
    url: TOKEN_URL,
    body: {
      access_token: RECORDED_TOKEN,
      expires_in: 3599,
      scope:
        "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly",
      token_type: "Bearer",
    },
  },
  {
    url: `${GMAIL_URL}/profile`,
    body: {
      emailAddress: RECORDED_ADDRESS,
      messagesTotal: 0,
      threadsTotal: 0,
      historyId: RECORDED_HISTORY_ID,
    },
  },
  {
    url: `${GMAIL_URL}/messages/send`,
    body: { id: "18c0f3a2b4d5e6f7", threadId: "18c0f3a2b4d5e6f7", labelIds: ["SENT"] },
  },
  {
    url: `${GMAIL_URL}/messages?${new URLSearchParams({ q: LAST_DAY, maxResults: "100" })}`,
    body: { resultSizeEstimate: 0 },
  },
  { url: `${GMAIL_URL}/history`, body: { historyId: RECORDED_HISTORY_ID } },
];
