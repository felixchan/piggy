import { Day, NewProject, Storefront } from "@piggy/core";
import { ProgramUpdate } from "@piggy/creators";
import { NewListing, NewVersion } from "@piggy/listing";
import { z } from "zod";

/**
 * A watch the seed makes, by its name: the tool it runs, when, and in which
 * countries (the project's, unless it names its own). Its inputs are made
 * from the project's context by the seed script's line for its tool.
 */
export const SeedWatch = z
  .object({
    name: z.string().trim().min(1),
    tool: z.string().min(1),
    cron: z.string().min(1),
    timezone: z.string().min(1),
    countries: z.array(Storefront).min(1).optional(),
  })
  .strict();
export type SeedWatch = z.infer<typeof SeedWatch>;

/**
 * **A seed file** (`pnpm db:seed [file]`): one project, its watches, its
 * first listing, its program's portal settings, and where its theme was
 * read from. The theme itself is `<PIGGY_PORTAL_FILES>/<slug>/theme.css`.
 */
export const SeedFile = z
  .object({
    project: NewProject,
    watches: z.array(SeedWatch).default([]),
    /** Its first listing, made only while the project has none. */
    listing: NewListing.extend({ version: NewVersion }),
    /** The program's settings, each set only where the program has none. */
    program: ProgramUpdate.default({}),
    /** Where the theme's file came from: what the theme records of its source. */
    theme: z.object({ source: z.string().min(1), readOn: Day }).strict(),
  })
  .strict();
export type SeedFile = z.infer<typeof SeedFile>;
