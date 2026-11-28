/**
 * The reading: the library's moments, from the holiday library, the
 * awareness table and the sky. It loads both libraries, so the console never
 * imports it; the tool's run and the api do.
 */
import {
  addDays,
  type Day,
  type DayRange,
  type ProjectContext,
  type StorefrontCode,
} from "@piggy/core";
import { awarenessDays } from "./awareness.ts";
import { HOLIDAYS_SOURCE, holidayOn, publicHolidays } from "./holidays.ts";
import { leadDays } from "./leads.ts";
import { type Gathered, gather, inOrder, overlaps, windowOf } from "./page.ts";
import { type Occurrence, occurrenceOf } from "./rules.ts";
import {
  type LibraryKind,
  libraryKinds,
  MOMENTS_DAYS,
  type Moment,
  type MomentsInput,
  type MomentsOutput,
} from "./schema.ts";
import { SKY_SOURCE, skyDays } from "./sky.ts";
import { SKY_TAGS } from "./tags.ts";

/** A moment as a source finds it in a year, before its country and lead are put to it. */
interface Found extends Occurrence {
  name: string;
  tags: readonly string[];
  source: string | null;
}

/** Each source of the library: a country's moments of its kind in a year. */
const readers: Record<LibraryKind, (country: StorefrontCode, year: number) => Found[]> = {
  holiday: (country, year) =>
    publicHolidays(country, year).map((holiday) => ({
      ...holiday,
      span: "day",
      tags: [],
      source: HOLIDAYS_SOURCE,
    })),
  awareness: (country, year) =>
    awarenessDays
      .filter((row) => row.countries.includes(country))
      .flatMap((row) => {
        const occurrence = occurrenceOf(row.rule, year, holidayOn(country, year));
        return occurrence
          ? [{ ...occurrence, name: row.name, tags: row.tags, source: row.source }]
          : [];
      }),
  sky: (country, year) =>
    skyDays(country, year).map((day) => ({
      ...day,
      span: "day",
      tags: SKY_TAGS,
      source: SKY_SOURCE,
    })),
};

/**
 * The years whose moments can reach a window: from the year before its
 * first day, for a week begun in late December, to the year of its last.
 */
const yearsOf = (window: DayRange): number[] => {
  const first = Number(window.from.slice(0, 4)) - 1;
  const last = Number(window.until.slice(0, 4));
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
};

/**
 * Whether a moment is about one of the subjects asked for. One about no
 * subject, such as a holiday, is kept whatever is asked; so is every moment
 * when nothing is.
 */
export const isAbout = (moment: { tags: readonly string[] }, tags: readonly string[]): boolean =>
  tags.length === 0 || moment.tags.length === 0 || moment.tags.some((tag) => tags.includes(tag));

/** The tool's work: one country's moments over a window, in order. */
export const calendar = (input: MomentsInput): MomentsOutput => {
  const window = windowOf(input.from, input.days);
  const moments = input.kinds
    .flatMap((kind) =>
      yearsOf(window).flatMap((year) =>
        readers[kind](input.country, year).map(
          ({ span, tags, ...found }): Moment => ({
            ...found,
            kind,
            tags: [...tags],
            country: input.country,
            postBy: addDays(found.date, -leadDays[span][kind]),
          }),
        ),
      ),
    )
    .filter((moment) => overlaps(moment, window) && isAbout(moment, input.tags))
    .sort(inOrder);
  return { country: input.country, ...window, moments };
};

/** One of a project's own dates, as its table holds it. */
export interface OwnDate {
  name: string;
  countries: readonly StorefrontCode[];
  date: Day;
  until: Day | null;
  leadDays: number;
  note: string;
}

/** A project's own dates in a window, one moment per country, each with its own lead. */
export const ownMoments = (dates: readonly OwnDate[], window: DayRange): Moment[] =>
  dates
    .flatMap((own) =>
      own.countries.map(
        (country): Moment => ({
          date: own.date,
          until: own.until ?? undefined,
          name: own.name,
          kind: "project",
          tags: [],
          country,
          source: null,
          postBy: addDays(own.date, -own.leadDays),
          note: own.note || undefined,
        }),
      ),
    )
    .filter((moment) => overlaps(moment, window));

/**
 * A project's calendar: the library's moments in each of its countries, on
 * the subjects it cares about, and its own dates, gathered.
 */
export const projectCalendar = ({
  context,
  dates,
  from,
  days = MOMENTS_DAYS,
}: {
  context: ProjectContext;
  dates: readonly OwnDate[];
  from: Day;
  days?: number;
}): DayRange & { moments: Gathered[] } => {
  const window = windowOf(from, days);
  const library = context.countries.flatMap(
    (country) =>
      calendar({ country, from, days, tags: context.momentTags ?? [], kinds: [...libraryKinds] })
        .moments,
  );
  return { ...window, moments: gather([...library, ...ownMoments(dates, window)]) };
};
