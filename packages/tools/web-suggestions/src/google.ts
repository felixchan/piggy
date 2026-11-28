import type { StorefrontCode } from "@piggy/core";
import { z } from "zod";
import type { LanguageCode } from "./schema.ts";

/**
 * Google's autocomplete: unofficial and widely used. `client=firefox`
 * answers JSON: `[query, [suggestion, …], [], { … }]`.
 */
export const COMPLETE_URL = "https://suggestqueries.google.com/complete/search";

/** Only the fields this tool reads: the query, and its suggestions in Google's order. */
export const GoogleSuggestions = z.tuple([z.string(), z.array(z.string())], z.unknown());
export type GoogleSuggestions = z.infer<typeof GoogleSuggestions>;

/** Google answered, but not with suggestions this tool can read. */
export class WebSuggestionsResponseError extends Error {
  override readonly name = "WebSuggestionsResponseError";

  constructor(
    message: string,
    readonly detail: { status: number; issues?: string[] },
  ) {
    super(message);
  }
}

/** The country goes as `gl` and the language as `hl`; spaces as `%20`. */
export const completeUrl = (
  query: string,
  where: { country: StorefrontCode; language: LanguageCode },
): string =>
  `${COMPLETE_URL}?client=firefox&hl=${where.language}&gl=${where.country}&q=${encodeURIComponent(query)}`;

const charsetOf = (response: Response) =>
  /charset=([^;]+)/i.exec(response.headers.get("content-type") ?? "")?.[1]?.trim() ?? "utf-8";

/** The body in the character set the headers name: Google's can follow `hl`. */
const textOf = async (response: Response): Promise<string> => {
  const charset = charsetOf(response);
  const bytes = await response.arrayBuffer();
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    throw new WebSuggestionsResponseError(
      `Google answered in an unknown character set, ${charset}`,
      {
        status: response.status,
      },
    );
  }
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The suggestions of one reply, in Google's order. */
export const readSuggestions = async (response: Response): Promise<string[]> => {
  if (!response.ok) {
    throw new WebSuggestionsResponseError(`Google answered ${response.status}`, {
      status: response.status,
    });
  }
  const parsed = GoogleSuggestions.safeParse(parseJson(await textOf(response)));
  if (!parsed.success) {
    throw new WebSuggestionsResponseError("Google's suggestions were malformed", {
      status: response.status,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    });
  }
  return parsed.data[1];
};
