import { boardRows } from "@piggy/board";
import { type Database, type ListingVersion, listings, projects } from "@piggy/db";
import {
  exportText,
  ListingFields,
  ListingPatch,
  NewListing,
  NewVersion,
  regionOf,
  VersionStatePatch,
} from "@piggy/listing";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { valid } from "../validate.ts";
import { readCells } from "./board.ts";

const noProject = { error: "no such project" as const };
const noListing = { error: "no such listing" as const };
const noVersion = { error: "no such version" as const };

/** A version's address: its project, its listing's locale, and its id. */
const VersionParam = z.object({ slug: z.string(), locale: z.string(), id: z.uuid() });

/** A version as the api gives it: its fields read by the field table. */
const shown = (version: ListingVersion) => ({
  ...version,
  fields: ListingFields.parse(version.fields),
});

/** The project and its listing in `locale`, or which of the two is missing. */
const listingAt = async (db: Database, slug: string, locale: string) => {
  const project = await projects.bySlug(db, slug);
  if (!project) return { missing: noProject };
  const listing = await listings.get(db, project.id, locale);
  return listing ? { project, listing } : { missing: noListing };
};

/**
 * A project's App Store page: one listing per localization, each change a
 * new version. The checks, the score and the comparison are
 * `@piggy/listing`'s, which the console calls on what this returns.
 */
export const listingRoutes = ({ db }: Services) =>
  new Hono<AppEnv>()
    .get("/:slug/listings", async (c) => {
      const project = await projects.bySlug(db, c.req.param("slug"));
      if (!project) return c.json(noProject, 404);
      return c.json({ listings: await listings.list(db, project.id) });
    })
    .post("/:slug/listings", valid("json", NewListing), async (c) => {
      const project = await projects.bySlug(db, c.req.param("slug"));
      if (!project) return c.json(noProject, 404);
      const { locale, countries } = c.req.valid("json");
      if (await listings.get(db, project.id, locale)) {
        return c.json(
          { error: "invalid" as const, issues: [{ field: "locale", message: "already listed" }] },
          409,
        );
      }
      const listing = await listings.create(db, {
        projectId: project.id,
        locale,
        countries: countries ?? regionOf(locale),
      });
      return c.json({ listing }, 201);
    })
    .get("/:slug/listings/:locale", async (c) => {
      const at = await listingAt(db, c.req.param("slug"), c.req.param("locale"));
      if (at.missing) return c.json(at.missing, 404);
      const { project, listing } = at;
      // The term board, over the listing's own countries.
      const read = { terms: project.context.terms, countries: listing.countries };
      const { latest } = await readCells(db, read);
      return c.json({
        listing,
        /** Newest first. */
        versions: (await listings.versions(db, listing.id)).map(shown),
        /** What `score` and `diff` read. */
        demand: { terms: read.terms, rows: boardRows({ ...project.context, ...read }, latest) },
      });
    })
    .patch("/:slug/listings/:locale", valid("json", ListingPatch), async (c) => {
      const at = await listingAt(db, c.req.param("slug"), c.req.param("locale"));
      if (at.missing) return c.json(at.missing, 404);
      const { countries } = c.req.valid("json");
      return c.json({ listing: await listings.setCountries(db, at.listing.id, countries) });
    })
    .post("/:slug/listings/:locale/versions", valid("json", NewVersion), async (c) => {
      const at = await listingAt(db, c.req.param("slug"), c.req.param("locale"));
      if (at.missing) return c.json(at.missing, 404);
      const version = await listings.addVersion(db, at.listing.id, c.req.valid("json"));
      return c.json({ version: shown(version) }, 201);
    })
    .patch(
      "/:slug/listings/:locale/versions/:id",
      valid("param", VersionParam),
      valid("json", VersionStatePatch),
      async (c) => {
        const { slug, locale, id } = c.req.valid("param");
        const at = await listingAt(db, slug, locale);
        if (at.missing) return c.json(at.missing, 404);
        const version = await listings.setState(db, at.listing.id, id, c.req.valid("json").state);
        return version ? c.json({ version: shown(version) }) : c.json(noVersion, 404);
      },
    )
    .get("/:slug/listings/:locale/versions/:id/export", valid("param", VersionParam), async (c) => {
      const { slug, locale, id } = c.req.valid("param");
      const at = await listingAt(db, slug, locale);
      if (at.missing) return c.json(at.missing, 404);
      const version = await listings.version(db, at.listing.id, id);
      if (!version) return c.json(noVersion, 404);
      return c.text(exportText(ListingFields.parse(version.fields)));
    });
