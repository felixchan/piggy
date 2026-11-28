import { Day, Storefront } from "@piggy/core";
import { z } from "zod";

/** The longest lead a date may ask for: a year. */
export const MOMENT_LEAD_MAX = 366;

/**
 * `POST /api/projects/:slug/moments`: one of a project's own dates, added
 * by hand. `until` is its last day when it runs longer than one; `leadDays`
 * is how many days before it the post should be ready.
 */
export const NewMoment = z
  .object({
    name: z.string().trim().min(1).max(120),
    countries: z.array(Storefront).min(1, "at least one country"),
    date: Day,
    until: Day.optional(),
    leadDays: z.number().int().min(0).max(MOMENT_LEAD_MAX).default(14),
    note: z.string().trim().max(500).default(""),
  })
  .refine((m) => m.until === undefined || m.date <= m.until, {
    message: "the last day comes on or after the first",
    path: ["until"],
  });
export type NewMoment = z.infer<typeof NewMoment>;
