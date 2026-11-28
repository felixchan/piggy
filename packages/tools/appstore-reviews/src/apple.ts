import { z } from "zod";

/** The App Store's own web page for an app. It answers a bare id with a redirect to its named address. */
export const PAGE_HOST = "https://apps.apple.com";

/** Where the page keeps the data it was drawn from: one JSON script. */
const SERVER_DATA = /<script[^>]*\bid="serialized-server-data"[^>]*>([\s\S]*?)<\/script>/;

/** Only the fields this tool reads. The reviewer's name is never read. */
const PageReview = z.object({
  id: z.string(),
  title: z.string(),
  contents: z.string(),
  rating: z.number().int().min(1).max(5),
  date: z.iso.datetime(),
});

const ReviewsShelf = z.object({
  items: z.array(z.object({ review: PageReview })),
});

/** The page's server data: its sections, each with shelves found by their key. */
export const ServerData = z.object({
  data: z.array(
    z.object({
      data: z
        .object({
          shelfMapping: z.object({ allProductReviews: ReviewsShelf.optional() }).optional(),
        })
        .optional(),
    }),
  ),
});
export type ServerData = z.infer<typeof ServerData>;
export type PageReview = z.infer<typeof PageReview>;

/** Apple answered, but not with a page of reviews this tool can read. */
export class AppStoreReviewsError extends Error {
  override readonly name = "AppStoreReviewsError";

  constructor(
    message: string,
    readonly detail: { status: number; issues?: string[] },
  ) {
    super(message);
  }
}

export const reviewsPageUrl = (input: { appId: string; country: string }): string => {
  const url = new URL(`/${input.country}/app/id${input.appId}`, PAGE_HOST);
  url.searchParams.set("see-all", "reviews");
  return url.toString();
};

/** A page holding only `data` as its server data: what a recording replays. */
export const pageOf = (data: unknown): string =>
  `<!doctype html><script type="application/json" id="serialized-server-data">${JSON.stringify(data)}</script>`;

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The reviews the page shows, in its order. */
export const readReviewsPage = async (response: Response): Promise<PageReview[]> => {
  const fail = (message: string, issues?: string[]) =>
    new AppStoreReviewsError(message, { status: response.status, issues });
  if (!response.ok) throw fail(`Apple answered ${response.status}`);

  const script = SERVER_DATA.exec(await response.text())?.[1];
  if (script === undefined) throw fail("The store's page carries no server data");
  const parsed = ServerData.safeParse(parseJson(script));
  if (!parsed.success) {
    throw fail(
      "The store's page data was malformed",
      parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    );
  }
  const shelf = parsed.data.data
    .map((section) => section.data?.shelfMapping?.allProductReviews)
    .find((found) => found !== undefined);
  if (!shelf) throw fail("The store's page carries no reviews");
  return shelf.items.map((item) => item.review);
};
