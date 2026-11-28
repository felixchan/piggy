import { z } from "zod";

/** Apple's public lookup api. It shares the search's limit of roughly twenty calls a minute. */
export const LOOKUP_URL = "https://itunes.apple.com/lookup";

/** Only the fields this tool reads. Everything else Apple sends is ignored. */
export const AppleLookupResponse = z.object({
  resultCount: z.number().int(),
  results: z.array(
    z.object({
      trackId: z.number().int(),
      bundleId: z.string(),
      trackName: z.string(),
      sellerName: z.string(),
      artistId: z.number().int(),
      primaryGenreName: z.string(),
      genres: z.array(z.string()).default([]),
      price: z.number().optional(),
      currency: z.string().optional(),
      averageUserRating: z.number().optional(),
      userRatingCount: z.number().int().default(0),
      userRatingCountForCurrentVersion: z.number().int().default(0),
      version: z.string(),
      releaseNotes: z.string().optional(),
      releaseDate: z.string(),
      currentVersionReleaseDate: z.string(),
      minimumOsVersion: z.string().optional(),
      /** Apple sends the size as a string of digits. */
      fileSizeBytes: z.string().regex(/^\d+$/).transform(Number).optional(),
      contentAdvisoryRating: z.string().optional(),
      languageCodesISO2A: z.array(z.string()).default([]),
      description: z.string().default(""),
      screenshotUrls: z.array(z.string()).default([]),
      artworkUrl512: z.string(),
      trackViewUrl: z.string(),
    }),
  ),
});
export type AppleLookupResponse = z.infer<typeof AppleLookupResponse>;

/** Apple answered, but not with a lookup this tool can read. */
export class AppStoreLookupError extends Error {
  override readonly name = "AppStoreLookupError";

  constructor(
    message: string,
    readonly detail: { status: number; issues?: string[] },
  ) {
    super(message);
  }
}

export const lookupUrl = (input: { appId: string; country: string }): string => {
  const url = new URL(LOOKUP_URL);
  url.searchParams.set("id", input.appId);
  url.searchParams.set("country", input.country);
  url.searchParams.set("entity", "software");
  return url.toString();
};

export const readLookupResponse = async (response: Response): Promise<AppleLookupResponse> => {
  if (!response.ok) {
    throw new AppStoreLookupError(`Apple answered ${response.status}`, {
      status: response.status,
    });
  }
  const body: unknown = await response.json().catch(() => undefined);
  const parsed = AppleLookupResponse.safeParse(body);
  if (!parsed.success) {
    throw new AppStoreLookupError("Apple's lookup response was malformed", {
      status: response.status,
      issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    });
  }
  return parsed.data;
};
