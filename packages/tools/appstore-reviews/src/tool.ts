import { defineTool } from "@piggy/core";
import { pageOf, readReviewsPage, reviewsPageUrl } from "./apple.ts";
import { ReviewsInput, ReviewsOutput } from "./schema.ts";

/** The recorded page: UV Index Widget - Worldwide, in the US. */
const RECORDED = { appId: "1100568288", country: "us" } as const;

export const appStoreReviews = defineTool({
  id: "appstore-reviews",
  version: 1,
  title: "App Store reviews",
  summary:
    "The reviews an app's store page shows in one country: what people dislike and wish for.",
  input: ReviewsInput,
  output: ReviewsOutput,
  prefill: (context) => ({
    appId: context.competitors[0]?.appStoreId,
    country: context.countries[0],
  }),
  async run(input, ctx) {
    const response = await ctx.fetch(reviewsPageUrl(input), { signal: ctx.signal });
    const reviews = await readReviewsPage(response);
    ctx.log("read reviews", {
      appId: input.appId,
      country: input.country,
      reviews: reviews.length,
    });
    return {
      appId: input.appId,
      country: input.country,
      fetchedAt: new Date().toISOString(),
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.contents,
        date: review.date,
      })),
    };
  },
  recordings: async () => [
    {
      url: reviewsPageUrl(RECORDED),
      contentType: "text/html",
      text: pageOf(
        (await import("../fixtures/reviews-uv-index-widget-us.json", { with: { type: "json" } }))
          .default,
      ),
    },
  ],
});
