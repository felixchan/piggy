/**
 * **A message as a mailbox sends it:** RFC 2822 text (Gmail's
 * `messages.send` takes it base64url, `@piggy/connector-gmail`). Plain
 * text, UTF-8, with the one-click unsubscribe headers Gmail asks of a bulk
 * sender (RFC 8058; Google's email sender guidelines).
 */
export interface Envelope {
  from: { name: string; address: string };
  to: string;
  subject: string;
  date: Date;
  /** `<id@domain>`. */
  messageId: string;
  /** A thread's later messages: the message answered, and every one before it. */
  inReplyTo: string | null;
  references: readonly string[];
  unsubscribe: { url: string; mailto: string };
  body: string;
}

const CRLF = "\r\n";

const bytesOf = (text: string) => new TextEncoder().encode(text);

const base64Of = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
};

const ascii = /^[\x20-\x7e]*$/;

/**
 * Text that may not be ASCII, as RFC 2047 encoded words of at most 75
 * characters each, split between characters, never inside one.
 */
const encodedWords = (text: string): string => {
  if (ascii.test(text)) return text;
  const words: string[] = [];
  let chunk = "";
  for (const char of text) {
    if (bytesOf(chunk + char).length > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += char;
  }
  words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${base64Of(bytesOf(word))}?=`).join(`${CRLF} `);
};

/** A display name: as it is, quoted when it holds a special, encoded when it isn't ASCII. */
const phrase = (name: string): string => {
  if (!ascii.test(name)) return encodedWords(name);
  return /[()<>@,;:\\".[\]]/.test(name) ? `"${name.replace(/(["\\])/g, "\\$1")}"` : name;
};

const pad = (n: number) => String(n).padStart(2, "0");
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** RFC 2822's date, in UTC: `Fri, 30 Oct 2026 14:00:00 +0000`. */
export const mailDate = (date: Date): string =>
  `${DAYS[date.getUTCDay()]}, ${pad(date.getUTCDate())} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;

/** A Message-ID Piggy makes for its own message: the message's id at the mailbox's domain. */
export const messageIdFor = (id: string, address: string): string =>
  `<${id}@${address.slice(address.lastIndexOf("@") + 1)}>`;

/** The body, base64 in lines of 76, its line ends CRLF. */
const bodyBase64 = (body: string): string =>
  (base64Of(bytesOf(body.replace(/\r?\n/g, CRLF))).match(/.{1,76}/g) ?? []).join(CRLF);

/** The headers of a message, in order. */
export const headersOf = (envelope: Envelope): [string, string][] => [
  ["From", `${phrase(envelope.from.name)} <${envelope.from.address}>`],
  ["To", envelope.to],
  ["Subject", encodedWords(envelope.subject)],
  ["Date", mailDate(envelope.date)],
  ["Message-ID", envelope.messageId],
  ...(envelope.inReplyTo === null ? [] : [["In-Reply-To", envelope.inReplyTo] as [string, string]]),
  ...(envelope.references.length === 0
    ? []
    : [["References", envelope.references.join(`${CRLF} `)] as [string, string]]),
  ["List-Unsubscribe", `<${envelope.unsubscribe.url}>, <${envelope.unsubscribe.mailto}>`],
  ["List-Unsubscribe-Post", "List-Unsubscribe=One-Click"],
  ["MIME-Version", "1.0"],
  ["Content-Type", "text/plain; charset=utf-8"],
  ["Content-Transfer-Encoding", "base64"],
];

/** The message's RFC 2822 text. */
export const renderMessage = (envelope: Envelope): string =>
  [
    ...headersOf(envelope).map(([name, value]) => `${name}: ${value}`),
    "",
    bodyBase64(envelope.body),
  ].join(CRLF);

/** The mailto of the List-Unsubscribe header: the mailbox, with the subject `unsubscribe`. */
export const unsubscribeMailto = (address: string): string =>
  `mailto:${address}?subject=unsubscribe`;
