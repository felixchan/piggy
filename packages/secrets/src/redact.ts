import type { Log } from "@piggy/core";

/** What a field is called when it holds a secret: its value never reaches a log or an error. */
const secretName =
  /secret|password|passphrase|token|authorization|cookie|credential|private_?key|api_?key|service_?account|assertion|ciphertext/i;

export const REDACTED = "[redacted]";

/**
 * Secrets written into text, by their shape: a PEM key, a JWT, a bearer
 * token, a RevenueCat key, an agent's door key, and a field named like a
 * secret with its value.
 */
const secretsInText: readonly [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, REDACTED],
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, REDACTED],
  [/(bearer\s+)[\w.~+/=-]+/gi, `$1${REDACTED}`],
  [/\b(?:sk|atk)_[A-Za-z0-9]{8,}/g, REDACTED],
  [/\bpig_[\w-]{16,}/g, REDACTED],
  [
    new RegExp(
      `((?:"|')?[\\w-]*(?:${secretName.source})[\\w-]*(?:"|')?\\s*[:=]\\s*)("(?:[^"\\\\]|\\\\.)*"|'[^']*'|[^\\s,;}&]+)`,
      "gi",
    ),
    `$1${REDACTED}`,
  ],
];

/** A text with every secret it carries replaced by `[redacted]`. */
export const redactText = (text: string): string =>
  secretsInText.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);

/**
 * A value with every field named like a secret removed, at any depth, and
 * every string's secrets redacted. An error becomes its name and message.
 */
export const redact = (value: unknown): unknown => {
  if (typeof value === "string") return redactText(value);
  if (value instanceof Error) return redactText(`${value.name}: ${value.message}`);
  if (Array.isArray(value)) return value.map(redact);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [
        key,
        secretName.test(key) ? REDACTED : redact(field),
      ]),
    );
  }
  return value;
};

/** An error's message, safe to store or show: its secrets redacted. */
export const describeError = (error: unknown): string =>
  redactText(error instanceof Error ? `${error.name}: ${error.message}` : String(error));

/**
 * The log every process writes: one JSON line per call, every line passed
 * through `redact` first, so no secret is ever written.
 */
export const jsonLog =
  (write: (line: string) => void = console.log): Log =>
  (message, data) =>
    write(JSON.stringify(redact({ at: new Date().toISOString(), message, ...data })));
