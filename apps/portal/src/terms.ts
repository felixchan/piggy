import { storefronts } from "@piggy/core";

/**
 * **Apple's required words, on every page that gives out a code** (the
 * Developer Program License Agreement, Schedule 2 §3.13): the
 * expiry or "while supplies last" (a creator's code has no expiry: it runs
 * while its redemptions last, and ends with the deal), the territories, that an Apple Account
 * is required, that codes are not for resale and have no cash value, who
 * provides the offer, and a link to the full terms. Each a row, so none
 * can be left out; the page shows them in this order, whether or not a
 * code is live.
 */
export interface TermsFacts {
  /** Lower-case storefront codes: the program's territories. */
  territories: readonly string[];
  /** Who provides the offer: the project's payer, from its terms file. */
  provider: string;
}

/** A list in words: "the United States, Australia and New Zealand". */
const listed = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const territoryName = (code: string): string => {
  const name = storefronts.find((s) => s.code === code)?.name ?? code.toUpperCase();
  return ["United States", "United Kingdom"].includes(name) ? `the ${name}` : name;
};

export const termsRows = {
  expiry: () => "While supplies last.",
  territories: ({ territories }: TermsFacts) =>
    `Available in ${listed(territories.map(territoryName))}.`,
  account: () => "An Apple Account is required.",
  resale: () => "Codes are not for resale and have no cash value.",
  // A name that ends its own sentence ("Example Co.") takes no second full stop.
  provider: ({ provider }: TermsFacts) => `Offer provided by ${provider.replace(/\.$/, "")}.`,
} as const satisfies Record<string, (facts: TermsFacts) => string>;

/** The required lines, in order; the page adds the link to the full terms after them. */
export const termsLines = (facts: TermsFacts): string[] =>
  Object.values(termsRows).map((row) => row(facts));

/** The full terms' address on the go host. */
export const TERMS_PATH = "/terms";
