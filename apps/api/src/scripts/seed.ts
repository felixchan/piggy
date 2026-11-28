import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type AnyTool,
  addCompetitors,
  changeSources,
  type ProjectContext,
  type StorefrontCode,
  themeFromCss,
} from "@piggy/core";
import type { ProgramUpdate } from "@piggy/creators";
import { changes, connect, creators, listings, projects, watches } from "@piggy/db";
import { regionOf } from "@piggy/listing";
import { appInputs, appStoreApp } from "@piggy/tool-appstore-app";
import { appStoreReviews, reviewsInputs } from "@piggy/tool-appstore-reviews";
import { appStoreSearch, searchInputs } from "@piggy/tool-appstore-search";
import { appStoreSuggestions, suggestionsInputs } from "@piggy/tool-appstore-suggestions";
import { webSuggestions, webSuggestionsInputs } from "@piggy/tool-web-suggestions";
import { readEnv } from "../env.ts";
import { SeedFile } from "../seed.ts";

/** The sample's seed, read when no file is named. */
const sampleSeed = fileURLToPath(new URL("../../../../seed/tidewise.json", import.meta.url));

/** A watch's tool, and the inputs it runs from the project's context in its countries. */
interface WatchTool {
  tool: AnyTool;
  inputs: (context: ProjectContext, countries: StorefrontCode[]) => unknown[];
}

const appIds = (context: ProjectContext) => context.competitors.map((c) => c.appStoreId);

/** Each tool a seed's watch may run, by its id: one line per tool. */
const watchTools: Record<string, WatchTool> = {
  [appStoreSearch.id]: { tool: appStoreSearch, inputs: (c, k) => searchInputs(c.terms, k) },
  [appStoreSuggestions.id]: {
    tool: appStoreSuggestions,
    inputs: (c, k) => suggestionsInputs(c.terms, k),
  },
  [appStoreApp.id]: { tool: appStoreApp, inputs: (c, k) => appInputs(appIds(c), k) },
  [appStoreReviews.id]: { tool: appStoreReviews, inputs: (c, k) => reviewsInputs(appIds(c), k) },
  [webSuggestions.id]: { tool: webSuggestions, inputs: (c, k) => webSuggestionsInputs(c.terms, k) },
};

const toolOf = (id: string): WatchTool => {
  const found = watchTools[id];
  if (!found) {
    throw new Error(`a seed's watch runs "${id}": one of ${Object.keys(watchTools).join(", ")}`);
  }
  return found;
};

/**
 * `pnpm db:seed [file]`, idempotent: it makes what is missing and never
 * overwrites. The file is a seed (`SeedFile`), the sample's unless one is
 * named; a relative path is read from where the command was run.
 */
const named = process.argv[2];
const file = named ? resolve(process.env.INIT_CWD ?? process.cwd(), named) : sampleSeed;
const seed = SeedFile.parse(JSON.parse(readFileSync(file, "utf8")));
const tools = seed.watches.map((watch) => ({ ...watch, ...toolOf(watch.tool) }));

const env = readEnv();
const { db, close } = connect(env.DATABASE_URL);
try {
  const made = await projects.ensure(db, seed.project);
  // Competitors the owner has added stay; only the seed's missing ones are appended.
  const context = addCompetitors(made.context, seed.project.context.competitors);
  // The moment tags are seeded only where the owner has set none.
  context.momentTags ??= seed.project.context.momentTags;
  const project = (await projects.update(db, made.slug, { context })) ?? made;
  const seeded = [];
  for (const { name, tool, inputs, cron, timezone, countries } of tools) {
    seeded.push(
      (await watches.byName(db, name)) ??
        // Seeded disabled, so it has no schedule yet: the owner turns it on.
        (await watches.create(db, {
          name,
          toolId: tool.id,
          inputs: inputs(project.context, countries ?? project.context.countries).map((input) =>
            tool.input.parse(input),
          ),
          projectId: project.id,
          cron,
          timezone,
          enabled: false,
        })),
    );
  }
  // Seeded only while the project has no listing at all: the owner's own are never touched.
  const hasListing = (await listings.list(db, project.id)).length > 0;
  if (!hasListing) {
    const { locale, countries, version } = seed.listing;
    const listing = await listings.create(db, {
      projectId: project.id,
      locale,
      countries: countries ?? regionOf(locale),
    });
    await listings.addVersion(db, listing.id, version);
  }
  // A live version marked before Piggy recorded changes, recorded once now: the day it went live
  // isn't known, so it is the day of this seed.
  const recorded = new Set((await changes.list(db, project.id)).map((change) => change.ref));
  let liveRecorded = 0;
  for (const listing of await listings.list(db, project.id)) {
    const live = (await listings.versions(db, listing.id)).find((v) => v.state === "live");
    if (!live || recorded.has(live.id)) continue;
    const went = {
      versionId: live.id,
      locale: listing.locale,
      number: live.number,
      note: live.note,
    };
    await changes.record(db, project.id, changeSources.listing(went, new Date()));
    liveRecorded += 1;
  }
  const program = await creators.program(db, project.id, project.context.countries);
  const unset = Object.fromEntries(
    Object.entries(seed.program).filter(([key]) => program[key as keyof ProgramUpdate] === null),
  ) as ProgramUpdate;
  if (Object.keys(unset).length > 0) {
    await creators.updateProgram(db, project.id, project.context.countries, unset);
  }
  // The theme's file is the source, so it is read again each time.
  const css = readFileSync(join(env.PIGGY_PORTAL_FILES, project.slug, "theme.css"), "utf8");
  await projects.setTheme(db, project.slug, themeFromCss(css, seed.theme));
  const lines = seeded.map(
    (w) => `watch "${w.name}" (${w.inputs.length} inputs, ${w.enabled ? "enabled" : "disabled"})`,
  );
  console.log(
    `seeded: project ${project.slug} (${project.context.competitors.length} competitors); ${lines.join("; ")}; listing ${hasListing ? "kept as it was" : `${seed.listing.locale}, a first draft`}; ${liveRecorded} live listing recorded as a change; portal ${Object.keys(unset).join(", ") || "kept as it was"}; theme read`,
  );
} finally {
  await close();
}
