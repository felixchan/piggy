import { z } from "zod";
import { Day, dayOf } from "./day.ts";
import { Dimension } from "./metric.ts";

/** What was done to a project that could move its numbers. */
export const changeKinds = ["listing", "price", "release", "campaign", "post", "other"] as const;
export const ChangeKind = z.enum(changeKinds);
export type ChangeKind = z.infer<typeof ChangeKind>;

const ChangeTitle = z.string().trim().min(1).max(120);
const ChangeNote = z.string().trim().max(500);

/** `POST /api/projects/:slug/changes`: a change added by hand, on its day. */
export const NewChange = z.object({
  day: Day,
  kind: ChangeKind,
  title: ChangeTitle,
  note: ChangeNote.default(""),
});
export type NewChange = z.infer<typeof NewChange>;

/** A change as Piggy records it: by hand, or by one of its own sources, pointing at what it was. */
export interface RecordedChange extends NewChange {
  /** What it points at, such as a listing version's id; null by hand. */
  ref: string | null;
}

/** A listing version going live, as the source reads it. */
export interface ListingWentLive {
  versionId: string;
  locale: string;
  number: number;
  note: string;
}

/**
 * Where Piggy records a change itself, one row per source: what each one
 * sees, and the change it records, on the day it happens. Marking a listing
 * version live is the first; the next source is one row and the one call
 * where its event happens.
 */
export const changeSources = {
  listing: (live: ListingWentLive, at: Date): RecordedChange => ({
    day: dayOf(at),
    kind: "listing",
    title: `Listing ${live.locale}: version ${live.number} live`,
    note: live.note,
    ref: live.versionId,
  }),
} satisfies Record<string, (event: never, at: Date) => RecordedChange>;

/**
 * The funnel's four rates an experiment can ask about, each named by the
 * step it turns into: page views from impressions, downloads from page
 * views, trials from downloads, and paid from trials.
 */
export const experimentRates = ["page_views", "downloads", "trials", "paid"] as const;
export const ExperimentRate = z.enum(experimentRates);
export type ExperimentRate = z.infer<typeof ExperimentRate>;

/** The default and the bounds of an experiment's windows, in days. */
export const EXPERIMENT_DAYS = { default: 14, min: 1, max: 90 } as const;
export const EXPERIMENT_SETTLE = { default: 2, min: 0, max: 30 } as const;

/** One dimension's value the rate is read in, such as a country or a campaign. */
export const ExperimentFilter = z.object({ dim: Dimension, value: z.string().trim().min(1) });
export type ExperimentFilter = z.infer<typeof ExperimentFilter>;

/** `POST /api/projects/:slug/changes/:id/experiments`: a question asked of one change. */
export const NewExperiment = z.object({
  /** One sentence: "Does the new subtitle turn more page views into downloads?" */
  question: z.string().trim().min(1).max(200),
  rate: ExperimentRate,
  /** The length of each side. */
  days: z
    .number()
    .int()
    .min(EXPERIMENT_DAYS.min)
    .max(EXPERIMENT_DAYS.max)
    .default(EXPERIMENT_DAYS.default),
  /** Days left out from the change's day on, while the store picks it up. */
  settle: z
    .number()
    .int()
    .min(EXPERIMENT_SETTLE.min)
    .max(EXPERIMENT_SETTLE.max)
    .default(EXPERIMENT_SETTLE.default),
  filter: ExperimentFilter.nullable().default(null),
});
export type NewExperiment = z.infer<typeof NewExperiment>;
