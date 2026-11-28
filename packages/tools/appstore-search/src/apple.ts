import { z } from "zod";

/** Apple's public search api. It is rate-limited to roughly twenty calls a minute. */
export const SEARCH_URL = "https://itunes.apple.com/search";

/** Only the fields this tool reads. Everything else Apple sends is ignored. */
export const AppleSearchResponse = z.object({
  resultCount: z.number().int(),
  results: z.array(
    z.object({
      trackId: z.number().int(),
      bundleId: z.string(),
      trackName: z.string(),
      sellerName: z.string(),
      primaryGenreName: z.string(),
      price: z.number().optional(),
      currency: z.string().optional(),
      averageUserRating: z.number().optional(),
      userRatingCount: z.number().int().default(0),
      releaseDate: z.string(),
      currentVersionReleaseDate: z.string(),
      trackViewUrl: z.string(),
      artworkUrl100: z.string(),
    }),
  ),
});
export type AppleSearchResponse = z.infer<typeof AppleSearchResponse>;

/** Apple answered, but not with a search result this tool can read. */
export class AppStoreResponseError extends Error {
  override readonly name = "AppStoreResponseError";

  constructor(
    message: string,
    readonly detail: { status: number; issues?: string[] },
  ) {
    super(message);
  }
}

export const searchUrl = (input: { term: string; country: string; limit: number }): string => {
  const url = new URL(SEARCH_URL);
  url.searchParams.set("term", input.term);
  url.searchParams.set("country", input.country);
  url.searchParams.set("entity", "software");
  url.searchParams.set("limit", String(input.limit));
  return url.toString();
};

export const readSearchResponse = async (response: Response): Promise<AppleSearchResponse> => {
  if (!response.ok) {
    throw new AppStoreResponseError(`Apple answered ${response.status}`, {
      status: response.status,
    });
  }
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = AppleSearchResponse.safeParse(body);
  if (!parsed.success) {
    throw new AppStoreResponseError("Apple's search response was malformed", {
      status: response.status,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    });
  }
  return parsed.data;
};
