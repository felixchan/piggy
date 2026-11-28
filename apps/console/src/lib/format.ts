import {
  type Day,
  type Dimension,
  type Move,
  type StorefrontCode,
  storefrontName,
} from "@piggy/core";

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const steps: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
  ["second", 1],
];

/** "3 minutes ago". */
export const ago = (iso: string, now = Date.now()): string => {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const [unit, size] = steps.find(([, size]) => Math.abs(seconds) >= size) ?? ["second", 1];
  return relative.format(Math.round(seconds / size), unit);
};

const stamp = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

/** "Oct 30, 2026, 7:00 AM". */
export const when = (iso: string): string => stamp.format(new Date(iso));

/** "1.2 s". */
export const took = (from: string | null, to: string | null): string =>
  from && to ? `${((new Date(to).getTime() - new Date(from).getTime()) / 1000).toFixed(1)} s` : "–";

const date = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

/** "Oct 30, 2026". */
export const day = (iso: string): string => date.format(new Date(iso));

const count = new Intl.NumberFormat("en");
export const number = (value: number): string => count.format(value);

/** A count, or "–" when there is none to show. */
export const known = (value: number | null): string => (value === null ? "–" : number(value));

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });

/** "33.3%", or "–" when there is nothing to divide by. */
export const rate = (ratio: { value: number | null } | null): string =>
  ratio?.value == null ? "–" : percent.format(ratio.value);

/** "1 review", "1,204 reviews": a number with its noun, singular or plural. */
export const counted = (value: number, one: string, many: string): string =>
  `${number(value)} ${value === 1 ? one : many}`;

/** "+14", "-2", "0": a change, signed. */
export const signed = (value: number, digits = 0): string =>
  new Intl.NumberFormat("en", {
    signDisplay: "exceptZero",
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);

/** "Free", "$2.99", or "–" when the store gave none. */
export const price = (amount: number | null, currency: string | null): string =>
  amount === null
    ? "–"
    : amount === 0
      ? "Free"
      : new Intl.NumberFormat("en", { style: "currency", currency: currency ?? "USD" }).format(
          amount,
        );

const size = new Intl.NumberFormat("en", {
  style: "unit",
  unit: "megabyte",
  maximumFractionDigits: 1,
});

/** "74.1 MB". */
export const megabytes = (bytes: number): string => size.format(bytes / 1_000_000);

export const country = (code: StorefrontCode): string => `${storefrontName(code)} (${code})`;

/** One value of an input: a flag shows as its name when on, and not at all when off. */
const inputPart = ([name, value]: [string, unknown]): string[] =>
  typeof value === "boolean" ? (value ? [name] : []) : [String(value)];

/** A run's input in one line, for any tool: its values in order. */
export const inputLine = (input: unknown): string =>
  input && typeof input === "object"
    ? Object.entries(input).flatMap(inputPart).join(" · ")
    : String(input);

/** A text box's entries: one a line, trimmed, blank lines dropped. */
export const lines = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** A move between two runs, as its table cell; nothing when there was no earlier run. */
export const moveLabel = (move: Move | undefined): string => {
  switch (move?.kind) {
    case undefined:
      return "";
    case "new":
      return "new";
    case "gone":
      return "gone";
    case "same":
      return "–";
    case "up":
      return `▲ ${move.by}`;
    case "down":
      return `▼ ${move.by}`;
  }
};

/** A calendar day has no zone of its own: it is read and written as UTC, so it never shifts. */
const calendarDate = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" });
  return (day: Day): string => format.format(new Date(`${day}T00:00:00Z`));
};

/** "Sun, Nov 15". */
export const shortDay = calendarDate({ weekday: "short", month: "short", day: "numeric" });

/** "Oct 28": a ledger day. */
export const dayLabel = calendarDate({ month: "short", day: "numeric" });

/** "November 2026". */
export const monthTitle = calendarDate({ month: "long", year: "numeric" });

/** Today where the browser is, `YYYY-MM-DD`. */
export const today = (now = new Date()): Day =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part, i) => String(part).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");

/** Each dimension a fact may be split by, as a heading. */
export const dimensionTitles: Record<Dimension, string> = {
  country: "Country",
  sourceType: "Source type",
  campaign: "Campaign",
  page: "Page",
  query: "Query",
  product: "Product",
  platform: "Platform",
  offerCode: "Offer code",
};
