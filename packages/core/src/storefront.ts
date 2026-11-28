import { z } from "zod";

/**
 * The App Store storefronts Piggy knows. Every tool's country input
 * validates against this table; adding a country is one row.
 *
 * `storeFrontId` is Apple's own number for the storefront, which the store's
 * private endpoints take in the `X-Apple-Store-Front` header. Each was
 * checked with one call on 2026-10-30.
 *
 * `alpha3` is the country's ISO 3166-1 alpha-3 code, lowercased as Google's
 * Search Console writes it (`usa`).
 *
 * `zone` is the country's main time zone, where an instant (a solstice)
 * becomes the country's date; `hemisphere` is where its seasons fall.
 */
export const storefronts = [
  {
    code: "us",
    name: "United States",
    storeFrontId: 143441,
    alpha3: "usa",
    zone: "America/New_York",
    hemisphere: "north",
  },
  {
    code: "au",
    name: "Australia",
    storeFrontId: 143460,
    alpha3: "aus",
    zone: "Australia/Sydney",
    hemisphere: "south",
  },
  {
    code: "nz",
    name: "New Zealand",
    storeFrontId: 143461,
    alpha3: "nzl",
    zone: "Pacific/Auckland",
    hemisphere: "south",
  },
  {
    code: "gb",
    name: "United Kingdom",
    storeFrontId: 143444,
    alpha3: "gbr",
    zone: "Europe/London",
    hemisphere: "north",
  },
  {
    code: "ie",
    name: "Ireland",
    storeFrontId: 143449,
    alpha3: "irl",
    zone: "Europe/Dublin",
    hemisphere: "north",
  },
  {
    code: "ca",
    name: "Canada",
    storeFrontId: 143455,
    alpha3: "can",
    zone: "America/Toronto",
    hemisphere: "north",
  },
  {
    code: "sg",
    name: "Singapore",
    storeFrontId: 143464,
    alpha3: "sgp",
    zone: "Asia/Singapore",
    hemisphere: "north",
  },
  {
    code: "jp",
    name: "Japan",
    storeFrontId: 143462,
    alpha3: "jpn",
    zone: "Asia/Tokyo",
    hemisphere: "north",
  },
  {
    code: "kr",
    name: "South Korea",
    storeFrontId: 143466,
    alpha3: "kor",
    zone: "Asia/Seoul",
    hemisphere: "north",
  },
  {
    code: "de",
    name: "Germany",
    storeFrontId: 143443,
    alpha3: "deu",
    zone: "Europe/Berlin",
    hemisphere: "north",
  },
  {
    code: "fr",
    name: "France",
    storeFrontId: 143442,
    alpha3: "fra",
    zone: "Europe/Paris",
    hemisphere: "north",
  },
] as const;

export type StorefrontCode = (typeof storefronts)[number]["code"];
export type Hemisphere = (typeof storefronts)[number]["hemisphere"];
type StorefrontRow = (typeof storefronts)[number];

const codes = storefronts.map((s) => s.code) as [StorefrontCode, ...StorefrontCode[]];

export const Storefront = z.enum(codes);

const byCode = Object.fromEntries(storefronts.map((s) => [s.code, s])) as Record<
  StorefrontCode,
  StorefrontRow
>;

export const storefrontName = (code: StorefrontCode): string => byCode[code].name;

export const storeFrontId = (code: StorefrontCode): number => byCode[code].storeFrontId;

const byAlpha3 = new Map<string, StorefrontCode>(storefronts.map((s) => [s.alpha3, s.code]));

/**
 * A country named by its alpha-3 code (`usa`), as the storefront code the
 * ledger keeps (`us`). A country not in the table keeps its code as it came.
 */
export const countryOfAlpha3 = (alpha3: string): string =>
  byAlpha3.get(alpha3.toLowerCase()) ?? alpha3;

/** Apple's territory id for a storefront: its alpha-3 code, upper-case (`USA`). */
export const territoryOf = (code: StorefrontCode): string => byCode[code].alpha3.toUpperCase();

/** The country's main time zone, an IANA name (`America/New_York`). */
export const storefrontZone = (code: StorefrontCode): string => byCode[code].zone;

export const hemisphereOf = (code: StorefrontCode): Hemisphere => byCode[code].hemisphere;
