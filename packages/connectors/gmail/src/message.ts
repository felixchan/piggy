import { z } from "zod";

/** base64url without padding, as Gmail's `raw` takes a message. */
export const base64Url = (text: string): string => {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** base64url back to text: a part's `body.data` as Gmail gives it. */
export const fromBase64Url = (data: string): string => {
  const binary = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
};

interface Part {
  mimeType: string;
  headers: { name: string; value: string }[];
  body: { data?: string | undefined };
  parts: Part[];
}

/** A message part, as `format=full` gives it: only the fields read. */
const MessagePart: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().default(""),
    headers: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
    body: z.object({ data: z.string().optional() }).default({}),
    parts: z.array(MessagePart).default([]),
  }),
);

/** `users.messages.get` with `format=full`: the fields the outbox reads. */
export const GmailMessageResource = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).default([]),
  /** Milliseconds since the epoch, as text. */
  internalDate: z.string(),
  payload: MessagePart,
});
export type GmailMessageResource = z.infer<typeof GmailMessageResource>;

/**
 * **A message as the outbox reads it:** its Gmail ids and labels, who it
 * is from, its subject, its own Message-ID, every Message-ID it refers to
 * (In-Reply-To, References, and those of a message it carries, as a bounce
 * or an abuse report does), its plain text, and its report type.
 */
export interface GmailMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  receivedAt: Date;
  from: string;
  subject: string;
  messageId: string | null;
  references: string[];
  text: string;
  /** RFC 6522's `report-type` of a `multipart/report`: `delivery-status`, `feedback-report`. */
  reportType: string | null;
}

const headerOf = (part: Part, name: string): string | undefined =>
  part.headers.find((header) => header.name.toLowerCase() === name)?.value;

const ids = (text: string | undefined): string[] => text?.match(/<[^<>\s]+@[^<>\s]+>/g) ?? [];

const decoded = (part: Part): string => (part.body.data ? fromBase64Url(part.body.data) : "");

/** Every part, depth first; a message it carries (`message/rfc822`) is gone into only when asked. */
const partsOf = function* (part: Part, intoCarried: boolean): Generator<Part> {
  yield part;
  if (!intoCarried && part.mimeType === "message/rfc822") return;
  for (const child of part.parts) yield* partsOf(child, intoCarried);
};

/** The message's own text: its first plain part, or its first HTML part without tags. */
const textOf = (payload: Part): string => {
  const own = [...partsOf(payload, false)];
  const plain = own.find((part) => part.mimeType === "text/plain" && part.body.data);
  if (plain) return decoded(plain);
  const html = own.find((part) => part.mimeType === "text/html" && part.body.data);
  return html
    ? decoded(html)
        .replace(/<br\s*\/?>|<\/p>/gi, "\n")
        .replace(/<[^>]+>/g, "")
    : "";
};

/** The Message-IDs a carried message, its headers or a delivery report name. */
const carriedIds = (payload: Part): string[] =>
  [...partsOf(payload, true)]
    .slice(1)
    .flatMap((part) => [
      ...ids(headerOf(part, "message-id")),
      ...(part.mimeType.startsWith("message/") || part.mimeType === "text/rfc822-headers"
        ? [...decoded(part).matchAll(/^(?:message-id|in-reply-to|references):\s*(.+)$/gim)].flatMap(
            (line) => ids(line[1]),
          )
        : []),
    ]);

/** A message Gmail gave, read for the reply rules. */
export const readMessage = (resource: GmailMessageResource): GmailMessage => {
  const { payload } = resource;
  const contentType = headerOf(payload, "content-type") ?? payload.mimeType;
  return {
    id: resource.id,
    threadId: resource.threadId,
    labelIds: resource.labelIds,
    receivedAt: new Date(Number(resource.internalDate)),
    from: headerOf(payload, "from") ?? "",
    subject: headerOf(payload, "subject") ?? "",
    messageId: ids(headerOf(payload, "message-id"))[0] ?? null,
    references: [
      ...new Set([
        ...ids(headerOf(payload, "in-reply-to")),
        ...ids(headerOf(payload, "references")),
        ...carriedIds(payload),
      ]),
    ],
    text: textOf(payload),
    reportType: /multipart\/report/i.test(contentType)
      ? (/report-type="?([\w-]+)"?/i.exec(contentType)?.[1]?.toLowerCase() ?? null)
      : null,
  };
};
