import { Storefront, type StorefrontCode } from "@piggy/core";
import { z } from "zod";

/**
 * Where a listing's version stands: written, sent to App Review, on the
 * store, or replaced. At most one of a listing's versions is `live`.
 */
export const listingStates = ["draft", "submitted", "live", "retired"] as const;
export const ListingState = z.enum(listingStates);
export type ListingState = z.infer<typeof ListingState>;

/**
 * An App Store localization's code, as App Store Connect writes it: a
 * language, perhaps a script, perhaps a region (`en-US`, `ja`, `zh-Hans`).
 */
export const Locale = z
  .string()
  .regex(/^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-[A-Z]{2})?$/, "a localization, such as en-US");
export type Locale = z.infer<typeof Locale>;

/**
 * The countries a listing is scored in until they are ticked: the locale's
 * own region, when it is a storefront Piggy knows (`en-AU` → `au`), else
 * none. Which storefronts read which localization is not claimed here.
 */
export const regionOf = (locale: Locale): StorefrontCode[] => {
  const region = Storefront.safeParse(/-([A-Z]{2})$/.exec(locale)?.[1]?.toLowerCase());
  return region.success ? [region.data] : [];
};

/** `POST /api/projects/:slug/listings`: a localization, and the countries it is scored in. */
export const NewListing = z.object({
  locale: Locale,
  /** Left out, the locale's own region. */
  countries: z.array(Storefront).optional(),
});
export type NewListing = z.infer<typeof NewListing>;

/** `PATCH /api/projects/:slug/listings/:locale`: the countries ticked. */
export const ListingPatch = z.object({ countries: z.array(Storefront) });
export type ListingPatch = z.infer<typeof ListingPatch>;

/** `PATCH …/versions/:id`: a version's state, and nothing else. */
export const VersionStatePatch = z.object({ state: ListingState });
export type VersionStatePatch = z.infer<typeof VersionStatePatch>;
