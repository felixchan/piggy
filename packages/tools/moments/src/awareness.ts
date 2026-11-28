import type { StorefrontCode } from "@piggy/core";
import type { Rule } from "./rules.ts";

/** One awareness day, week or month, as its organisation keeps it. */
export interface AwarenessDay {
  name: string;
  countries: readonly StorefrontCode[];
  rule: Rule;
  /** What it is about: `sun`, `skin`, `health`. */
  tags: readonly string[];
  /** The organisation's own page for it. */
  source: string;
}

/**
 * The awareness table. Adding a day is one row; each row is checked against
 * its organisation's own page before it is added, and the check is noted on
 * the row.
 */
export const awarenessDays: readonly AwarenessDay[] = [
  {
    // Checked 2026-10-30: "held in the third week of November each year";
    // "2026: Sunday 15 – Sunday 22 November 2027: Sunday 21 – Sunday 28
    // November 2028: Sunday 19 – Sunday 26 November". Sunday to Sunday.
    name: "National Skin Cancer Action Week",
    countries: ["au"],
    rule: {
      kind: "week",
      starts: { kind: "nth-weekday", month: 11, weekday: "sunday", n: 3 },
      days: 8,
    },
    tags: ["sun", "skin", "health"],
    source:
      "https://www.cancer.org.au/cancer-information/causes-and-prevention/sun-safety/campaigns-and-events/national-skin-cancer-action-week",
  },
  {
    // Checked 2026-10-30: "Sun Awareness Week 2026 will be from 11 May to
    // 17 May". The page gives 2026 alone; its second Monday of May, Monday to
    // Sunday, is the rule read from it.
    name: "Sun Awareness Week",
    countries: ["gb"],
    rule: {
      kind: "week",
      starts: { kind: "nth-weekday", month: 5, weekday: "monday", n: 2 },
      days: 7,
    },
    tags: ["sun", "skin", "health"],
    source: "https://www.skinhealthinfo.org.uk/sun-awareness/",
  },
  {
    // Checked 2026-10-30: "May is Skin Cancer Awareness
    // Month". The whole of May.
    name: "Skin Cancer Awareness Month",
    countries: ["us"],
    rule: { kind: "month", month: 5 },
    tags: ["sun", "skin", "health"],
    source: "https://www.skincancer.org/get-involved/skin-cancer-awareness-month/",
  },
  {
    // Checked 2026-10-30: "Melanoma Monday occurs during Skin
    // Cancer Awareness Month on the first Monday in May." and "This year,
    // Melanoma Monday is Monday, May 4, 2026."
    name: "Melanoma Monday",
    countries: ["us"],
    rule: { kind: "nth-weekday", month: 5, weekday: "monday", n: 1 },
    tags: ["sun", "skin", "health"],
    source:
      "https://www.aad.org/public/public-health/awareness-campaigns/skin-cancer-awareness-month",
  },
  {
    // Checked 2026-10-30: "The National Council on Skin Cancer
    // Prevention designated the Friday before Memorial Day as Don't Fry Day."
    name: "Don't Fry Day",
    countries: ["us"],
    rule: { kind: "weekday-before", weekday: "friday", holiday: "Memorial Day" },
    tags: ["sun", "skin", "health"],
    source: "https://www.epa.gov/sunsafety/dont-fry-day",
  },
];
