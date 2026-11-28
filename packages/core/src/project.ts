import { z } from "zod";
import { Currency, DEFAULT_CURRENCY } from "./currency.ts";
import { Storefront } from "./storefront.ts";

/** The six fixed project hues. Each names a `--project-<hue>` token in `@piggy/ui`. */
export const projectHues = ["amber", "rose", "violet", "sky", "teal", "lime"] as const;
export const ProjectHue = z.enum(projectHues);
export type ProjectHue = z.infer<typeof ProjectHue>;

/** The word a run filter uses for "filed into no project". It can never be a slug. */
export const NO_PROJECT = "none";

export const Slug = z
  .string()
  .min(1)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and single hyphens")
  .refine((slug) => slug !== NO_PROJECT, `"${NO_PROJECT}" is reserved`);

export const AppStoreId = z.string().regex(/^\d+$/, "digits only");

/** A subject a moment is about, such as `sun`: one lower-case word or hyphenated words. */
export const MomentTag = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "one word, or words joined by hyphens");

/**
 * What a project brings to a tool. It knows nothing about tools: each tool
 * reads what it needs from here through its own `prefill`.
 */
export const ProjectContext = z.object({
  countries: z.array(Storefront).default([]),
  appStoreId: AppStoreId.optional(),
  competitors: z
    .array(z.object({ appStoreId: AppStoreId, name: z.string().trim().min(1) }))
    .default([]),
  terms: z.array(z.string().trim().min(1)).default([]),
  /**
   * The subjects whose awareness days the project posts about (`sun`,
   * `skin`, `health`). Absent, every subject.
   */
  momentTags: z.array(MomentTag).optional(),
  /**
   * The currency the project's money is in (ISO 4217): its ledger's
   * amounts, its creators' earnings and their payouts. Absent, US dollars.
   */
  currency: Currency.optional(),
});
export type ProjectContext = z.infer<typeof ProjectContext>;

/** The currency a project's money is in: its own, or the default. */
export const currencyOf = (context: Pick<ProjectContext, "currency">): string =>
  context.currency ?? DEFAULT_CURRENCY;

/** The context's fields that hold one text, such as the App Store id. */
export type ProjectText = {
  [K in keyof ProjectContext]-?: NonNullable<ProjectContext[K]> extends string ? K : never;
}[keyof ProjectContext];

/** What each of them is called where the owner sets it, on the project's page. */
export const projectTextTitles = {
  appStoreId: "App Store id",
  currency: "Currency",
} as const satisfies Record<ProjectText, string>;
export type Competitor = ProjectContext["competitors"][number];

/**
 * The context with each competitor not already in it appended, matched by
 * app id. What is there stays as it is, in its order.
 */
export const addCompetitors = (
  context: ProjectContext,
  competitors: readonly Competitor[],
): ProjectContext => {
  const all = [...context.competitors, ...competitors];
  return {
    ...context,
    competitors: all.filter((c, i) => all.findIndex((o) => o.appStoreId === c.appStoreId) === i),
  };
};

export const NewProject = z.object({
  slug: Slug,
  name: z.string().trim().min(1).max(80),
  hue: ProjectHue,
  context: ProjectContext,
});
export type NewProject = z.infer<typeof NewProject>;

/** A project's slug is its address, so it is fixed once made. */
export const ProjectPatch = NewProject.omit({ slug: true }).partial();
export type ProjectPatch = z.infer<typeof ProjectPatch>;
