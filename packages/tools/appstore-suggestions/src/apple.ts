import { type StorefrontCode, storeFrontId } from "@piggy/core";
import { z } from "zod";

/**
 * The App Store's own autocomplete: unofficial, the endpoint the store
 * itself calls as people type. Its body is an XML property list.
 */
export const HINTS_URL = "https://search.itunes.apple.com/WebObjects/MZSearchHints.woa/wa/hints";

/** Only the field this tool reads: each hint's term, in the store's order. */
export const AppleHints = z.object({
  hints: z.array(z.object({ term: z.string() })),
});
export type AppleHints = z.infer<typeof AppleHints>;

/** The store answered, but not with suggestions this tool can read. */
export class StoreSuggestionsResponseError extends Error {
  override readonly name = "StoreSuggestionsResponseError";

  constructor(
    message: string,
    readonly detail: { status: number; issues?: string[] },
  ) {
    super(message);
  }
}

/** Spaces as `%20`, the way the store's own hint links write them. */
export const hintsUrl = (query: string): string =>
  `${HINTS_URL}?clientApplication=Software&term=${encodeURIComponent(query)}`;

/** The storefront goes in a header, as Apple's own id. */
export const hintsHeaders = (country: StorefrontCode): Record<string, string> => ({
  "X-Apple-Store-Front": `${storeFrontId(country)}-1,29`,
});

const parsePlist = async (text: string): Promise<unknown> => {
  // The parser is loaded only when a run reads a reply, so it stays in the worker.
  const { parse } = await import("plist");
  try {
    return parse(text);
  } catch {
    return undefined;
  }
};

export const readHints = async (response: Response): Promise<AppleHints> => {
  if (!response.ok) {
    throw new StoreSuggestionsResponseError(`The store answered ${response.status}`, {
      status: response.status,
    });
  }
  const parsed = AppleHints.safeParse(await parsePlist(await response.text()));
  if (!parsed.success) {
    throw new StoreSuggestionsResponseError("The store's suggestions were malformed", {
      status: response.status,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    });
  }
  return parsed.data;
};
