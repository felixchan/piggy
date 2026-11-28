import { Day, dayOf, MomentTag, Storefront } from "@piggy/core";
import { z } from "zod";

/** Where the tool's moments come from: the holiday library, the awareness table, the sky. */
export const libraryKinds = ["holiday", "awareness", "sky"] as const;
export const LibraryKind = z.enum(libraryKinds);
export type LibraryKind = z.infer<typeof LibraryKind>;

/** Every kind of moment: the library's three, and a project's own dates. */
export const momentKinds = [...libraryKinds, "project"] as const;
export const MomentKind = z.enum(momentKinds);
export type MomentKind = z.infer<typeof MomentKind>;

/** How long a moment runs: one day, a week, a month. */
export const spans = ["day", "week", "month"] as const;
export type Span = (typeof spans)[number];

/** The window a run or a page reads unless it says otherwise, and the longest one run reads. */
export const MOMENTS_DAYS = 120;
export const MOMENTS_DAYS_MAX = 400;

export const MomentsInput = z.object({
  country: Storefront,
  /** The window's first day: today, in UTC, unless given. */
  from: Day.default(() => dayOf(new Date())),
  days: z.number().int().min(1).max(MOMENTS_DAYS_MAX).default(MOMENTS_DAYS),
  /** The awareness subjects to keep; none, every one. A moment with no subject is always kept. */
  tags: z.array(MomentTag).default([]),
  kinds: z
    .array(LibraryKind)
    .min(1, "at least one kind")
    .default([...libraryKinds]),
});
export type MomentsInput = z.infer<typeof MomentsInput>;

export const Moment = z.object({
  date: Day,
  /** The last day, for a week or a month. */
  until: Day.optional(),
  name: z.string(),
  kind: MomentKind,
  tags: z.array(z.string()),
  country: Storefront,
  /** Where it comes from: the organisation's page, or the library's. Null for a project's own. */
  source: z.url().nullable(),
  /** The day the post should be ready: the date less the kind's lead. */
  postBy: Day,
  /** A project's own note on its date. */
  note: z.string().optional(),
});
export type Moment = z.infer<typeof Moment>;

export const MomentsOutput = z.object({
  country: Storefront,
  /** The window read, both days included. */
  from: Day,
  until: Day,
  /** In order of date, then name. */
  moments: z.array(Moment),
});
export type MomentsOutput = z.infer<typeof MomentsOutput>;
