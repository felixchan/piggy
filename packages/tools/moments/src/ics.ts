import { addDays, type Day } from "@piggy/core";
import type { Gathered } from "./page.ts";
import type { MomentKind } from "./schema.ts";

/** What each kind is called in a calendar event's description. */
export const kindTitles: Record<MomentKind, string> = {
  holiday: "Public holiday",
  awareness: "Awareness",
  sky: "Sky",
  project: "The project's own",
};

/** RFC 5545 §3.1: a content line is folded once it would pass 75 octets. */
const LINE_OCTETS = 75;
const CRLF = "\r\n";

const encoder = new TextEncoder();

/** A long line folded into ones of at most 75 octets, each fold begun with a space, never inside a character. */
export const fold = (line: string): string => {
  const out: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > LINE_OCTETS) {
      out.push(current);
      current = " ";
      octets = 1;
    }
    current += char;
    octets += size;
  }
  out.push(current);
  return out.join(CRLF);
};

/** TEXT as RFC 5545 §3.3.11 escapes it: backslashes, semicolons, commas and line breaks. */
export const escapeText = (text: string): string =>
  text.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, "\\n");

/** `20261115`: a DATE value. */
const dateValue = (day: Day): string => day.replaceAll("-", "");

/** `20261030T120000Z`: a UTC DATE-TIME value. */
const stampValue = (at: Date): string =>
  `${at.toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`;

/** The same id for the same occasion on every export, so a calendar that imports twice updates. */
const uidOf = (moment: Gathered, part: "moment" | "post"): string =>
  [part, moment.kind, moment.date, moment.until ?? "", moment.countries.join("-"), moment.name]
    .join("-")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .concat("@piggy");

const countriesOf = (moment: Gathered) => moment.countries.join(", ");

/** An all-day event: DTEND is the day after the last, as RFC 5545 counts it. */
const event = (props: {
  uid: string;
  stamp: Date;
  first: Day;
  last: Day;
  summary: string;
  description: string;
  url: string | null;
}): string[] => [
  "BEGIN:VEVENT",
  `UID:${props.uid}`,
  `DTSTAMP:${stampValue(props.stamp)}`,
  `DTSTART;VALUE=DATE:${dateValue(props.first)}`,
  `DTEND;VALUE=DATE:${dateValue(addDays(props.last, 1))}`,
  `SUMMARY:${escapeText(props.summary)}`,
  `DESCRIPTION:${escapeText(props.description)}`,
  ...(props.url ? [`URL:${props.url}`] : []),
  "TRANSP:TRANSPARENT",
  "END:VEVENT",
];

/**
 * Moments as an iCalendar file: each moment as an all-day event over its
 * days, and its "post by" as an all-day event of its own, so a calendar
 * holds both. `stamp` is when the file is made.
 */
export const icsOf = ({
  name,
  moments,
  stamp,
}: {
  name: string;
  moments: readonly Gathered[];
  stamp: Date;
}): string => {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Piggy//Moments//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(name)}`,
    ...moments.flatMap((moment) => {
      const what = [kindTitles[moment.kind], countriesOf(moment), moment.note]
        .filter(Boolean)
        .join(" · ");
      return [
        ...event({
          uid: uidOf(moment, "moment"),
          stamp,
          first: moment.date,
          last: moment.until ?? moment.date,
          summary: `${moment.name} (${countriesOf(moment)})`,
          description: `${what}. Post by ${moment.postBy}.`,
          url: moment.source,
        }),
        ...event({
          uid: uidOf(moment, "post"),
          stamp,
          first: moment.postBy,
          last: moment.postBy,
          summary: `Post by: ${moment.name} (${countriesOf(moment)})`,
          description: `${what}. On ${moment.date}${moment.until ? ` until ${moment.until}` : ""}.`,
          url: moment.source,
        }),
      ];
    }),
    "END:VCALENDAR",
  ];
  return lines.map(fold).join(CRLF) + CRLF;
};
