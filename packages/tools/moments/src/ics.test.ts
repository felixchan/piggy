import { describe, expect, it } from "vitest";
import { escapeText, fold, icsOf } from "./ics.ts";
import type { Gathered } from "./page.ts";

/**
 * A reader of the file as RFC 5545 describes it: lines end in CRLF, a line
 * begun with a space continues the one before, and every component that
 * begins ends, in order. It returns each event's properties.
 */
const parse = (text: string) => {
  expect(text.endsWith("\r\n")).toBe(true);
  const raw = text.slice(0, -2).split("\r\n");
  for (const line of raw) {
    expect(line).not.toMatch(/[\r\n]/);
    expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  }
  const lines = raw.reduce<string[]>((all, line) => {
    if (line.startsWith(" ")) all[all.length - 1] += line.slice(1);
    else all.push(line);
    return all;
  }, []);
  const open: string[] = [];
  const events: Record<string, string>[] = [];
  for (const line of lines) {
    const colon = line.indexOf(":");
    expect(colon, line).toBeGreaterThan(0);
    const [name, value] = [line.slice(0, colon), line.slice(colon + 1)];
    if (name === "BEGIN") {
      open.push(value);
      if (value === "VEVENT") events.push({});
    } else if (name === "END") {
      expect(open.pop()).toBe(value);
    } else if (open.at(-1) === "VEVENT") {
      const event = events.at(-1);
      if (event) event[name] = value;
    }
  }
  expect(open).toEqual([]);
  expect(lines[0]).toBe("BEGIN:VCALENDAR");
  expect(lines).toContain("VERSION:2.0");
  return events;
};

const week: Gathered = {
  date: "2026-11-15",
  until: "2026-11-22",
  name: "National Skin Cancer Action Week",
  kind: "awareness",
  tags: ["sun"],
  countries: ["au"],
  source: "https://www.cancer.org.au/national-skin-cancer-action-week",
  postBy: "2026-10-16",
};
const christmas: Gathered = {
  date: "2026-12-25",
  name: "Christmas Day",
  kind: "holiday",
  tags: [],
  countries: ["au", "nz", "us"],
  source: "https://github.com/commenthol/date-holidays",
  postBy: "2026-12-18",
};
const own: Gathered = {
  date: "2026-11-20",
  name: "First UV-season day; Sydney, NSW",
  kind: "project",
  tags: [],
  countries: ["au"],
  source: null,
  postBy: "2026-11-10",
  note: "a long note that runs on and on, to be folded across more than one line of the file",
};

describe("icsOf", () => {
  const text = icsOf({
    name: "Tidewise · Moments",
    moments: [week, christmas, own],
    stamp: new Date("2026-10-30T12:00:00Z"),
  });
  const events = parse(text);

  it("parses, with each moment and its post by as all-day events", () => {
    expect(events).toHaveLength(6);
    for (const event of events) {
      expect(event["DTSTART;VALUE=DATE"]).toMatch(/^\d{8}$/);
      expect(event["DTEND;VALUE=DATE"]).toMatch(/^\d{8}$/);
      expect(event.DTSTAMP).toBe("20261030T120000Z");
      expect(event.UID).toMatch(/@piggy$/);
    }
    expect(new Set(events.map((e) => e.UID)).size).toBe(6);
  });

  it("runs a week over its days, the end the day after its last", () => {
    const [moment, post] = events;
    expect(moment).toMatchObject({
      SUMMARY: "National Skin Cancer Action Week (au)",
      "DTSTART;VALUE=DATE": "20261115",
      "DTEND;VALUE=DATE": "20261123",
      URL: week.source,
    });
    expect(post).toMatchObject({
      SUMMARY: "Post by: National Skin Cancer Action Week (au)",
      "DTSTART;VALUE=DATE": "20261016",
      "DTEND;VALUE=DATE": "20261017",
    });
  });

  it("escapes text, names the countries, and keeps the note", () => {
    expect(events[2]?.SUMMARY).toBe("Christmas Day (au\\, nz\\, us)");
    expect(events[4]?.SUMMARY).toBe("First UV-season day\\; Sydney\\, NSW (au)");
    expect(events[4]?.DESCRIPTION).toContain("a long note that runs on and on");
    expect(events[4]?.URL).toBeUndefined();
  });

  it("gives the same file for the same moments", () => {
    const again = icsOf({
      name: "Tidewise · Moments",
      moments: [week, christmas, own],
      stamp: new Date("2026-10-30T12:00:00Z"),
    });
    expect(again).toBe(text);
  });
});

describe("fold and escapeText", () => {
  it("folds at 75 octets, never inside a character", () => {
    const folded = fold(`SUMMARY:${"é".repeat(60)}`);
    for (const line of folded.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(
      folded
        .split("\r\n")
        .map((l, i) => (i === 0 ? l : l.slice(1)))
        .join(""),
    ).toBe(`SUMMARY:${"é".repeat(60)}`);
  });

  it("escapes backslashes, semicolons, commas and line breaks", () => {
    expect(escapeText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
  });
});
