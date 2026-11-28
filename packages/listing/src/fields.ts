import { characters, KEYWORD_FIELD_LIMIT } from "@piggy/tool-keyword-field";
import { z } from "zod";

/**
 * How a length is counted. Apple counts most fields in characters; it gives
 * the keyword field "up to 100 bytes of content" (`apple` below).
 */
export const units = {
  characters,
  bytes: (text: string): number => new TextEncoder().encode(text).length,
} as const;
export type Unit = keyof typeof units;

/** A field's limit, as Apple states it. */
export interface Limit {
  max: number;
  /** The fewest it may hold, where Apple says so. */
  min?: number;
  unit: Unit;
}

/** What a field holds: one text, the keyword field, or a list of one-line texts. */
export type Kind = "text" | "keywords" | "lines";

/** Apple's page for each field's limit, read once each on 2026-10-30. */
export const applePages = {
  app: "https://developer.apple.com/help/app-store-connect/reference/app-information/app-information",
  version:
    "https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information",
} as const;

interface FieldRow {
  kind: Kind;
  /** App Store Connect's own name for the field. */
  label: string;
  /** Null for a list that is not a store field. */
  limit: Limit | null;
  /** Where Apple states the limit; null where it is not a store field. */
  apple: keyof typeof applePages | null;
}

/**
 * A listing's fields, as data: each one's kind, its limit, and where Apple
 * states it. The editor shows them in this order.
 */
export const fieldTable = {
  name: {
    kind: "text",
    label: "Name",
    limit: { max: 30, min: 2, unit: "characters" },
    apple: "app",
  },
  subtitle: {
    kind: "text",
    label: "Subtitle",
    limit: { max: 30, unit: "characters" },
    apple: "app",
  },
  keywords: {
    kind: "keywords",
    label: "Keywords",
    limit: { max: KEYWORD_FIELD_LIMIT, unit: "bytes" },
    apple: "version",
  },
  promotionalText: {
    kind: "text",
    label: "Promotional Text",
    limit: { max: 170, unit: "characters" },
    apple: "version",
  },
  description: {
    kind: "text",
    label: "Description",
    limit: { max: 4000, unit: "characters" },
    apple: "version",
  },
  whatsNew: {
    kind: "text",
    label: "What's New in This Version",
    limit: { max: 4000, unit: "characters" },
    apple: "version",
  },
  /** The words drawn on each picture, in order: not a store field, versioned with the rest. */
  screenshotCaptions: {
    kind: "lines",
    label: "Screenshot captions",
    limit: null,
    apple: null,
  },
} as const satisfies Record<string, FieldRow>;

export type FieldId = keyof typeof fieldTable;
export const fieldIds = Object.keys(fieldTable) as FieldId[];

/**
 * The order App Store Connect's pages give them: the app's information
 * (name, subtitle), then the version's (`applePages`). The captions, not a
 * store field, come last.
 */
export const appStoreConnectOrder: readonly FieldId[] = [
  "name",
  "subtitle",
  "promotionalText",
  "description",
  "keywords",
  "whatsNew",
  "screenshotCaptions",
];

/** A caption is one line. */
const OneLine = z.string().regex(/^[^\r\n]*$/, "one line each");

/** Each kind's schema: what a field of that kind holds. Lengths are findings, never refusals. */
const kindSchemas = {
  text: z.string().default(""),
  keywords: z.string().default(""),
  lines: z.array(OneLine).default([]),
} as const;

type FieldSchemas = { [F in FieldId]: (typeof kindSchemas)[(typeof fieldTable)[F]["kind"]] };

/** A version's fields, validated by the field table: each by its kind's schema. */
export const ListingFields = z.object(
  Object.fromEntries(fieldIds.map((id) => [id, kindSchemas[fieldTable[id].kind]])) as FieldSchemas,
);
export type ListingFields = z.infer<typeof ListingFields>;

/** A field's texts: one for a text field, each line for a list. */
export const textsOf = (fields: ListingFields, id: FieldId): string[] => {
  const value = fields[id];
  return typeof value === "string" ? [value] : value;
};

/** A field as one text: a list one line each. */
export const textOf = (fields: ListingFields, id: FieldId): string =>
  textsOf(fields, id).join("\n");

/** A field's length, counted in its limit's unit; null where it has no limit. */
export const lengthOf = (fields: ListingFields, id: FieldId): number | null => {
  const { limit } = fieldTable[id];
  return limit && units[limit.unit](textOf(fields, id));
};

/** `POST …/listings/:locale/versions`: the fields, and a note on why. */
export const NewVersion = z.object({
  fields: ListingFields,
  note: z.string().trim().max(500).default(""),
});
export type NewVersion = z.infer<typeof NewVersion>;
