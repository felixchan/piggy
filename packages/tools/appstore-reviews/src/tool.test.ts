import type { ToolContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import fixture from "../fixtures/reviews-uv-index-widget-us.json" with { type: "json" };
import { AppStoreReviewsError, pageOf } from "./apple.ts";
import { ReviewsInput, ReviewsOutput } from "./schema.ts";
import { appStoreReviews } from "./tool.ts";

const answering = (text: string, status = 200): ToolContext => ({
  fetch: async () => new Response(text, { status, headers: { "content-type": "text/html" } }),
  signal: new AbortController().signal,
  log: () => {},
});

const input = ReviewsInput.parse({ appId: "1100568288", country: "us" });
const page = pageOf(fixture);

describe("the input", () => {
  it("names the fields it rejects", () => {
    const result = ReviewsInput.safeParse({ appId: "uv-index", country: "zz" });
    expect(result.error?.issues.map((issue) => issue.path[0])).toEqual(["appId", "country"]);
  });
});

describe("appStoreReviews.run", () => {
  it("asks for the store's page of all reviews, in the input's country", async () => {
    let asked = "";
    let agent: string | null = null;
    await appStoreReviews.run(input, {
      ...answering(page),
      fetch: async (url, init) => {
        asked = String(url);
        agent = new Headers(init?.headers).get("User-Agent");
        return new Response(page);
      },
    });
    expect(asked).toBe("https://apps.apple.com/us/app/id1100568288?see-all=reviews");
    // The gentle fetch says who is asking; the tool sets no agent of its own.
    expect(agent).toBeNull();
  });

  it("parses the recorded page's reviews, in its order", async () => {
    const output = ReviewsOutput.parse(await appStoreReviews.run(input, answering(page)));
    expect(output).toMatchObject({ appId: "1100568288", country: "us" });
    expect(output.reviews).toHaveLength(10);
    expect(output.reviews[0]).toMatchObject({
      id: "6125186945",
      rating: 5,
      title: "Simple, beautiful app and a friendly developer",
      date: "2020-06-26T19:13:04.000Z",
    });
    expect(output.reviews.map((review) => review.rating)).toEqual([5, 5, 5, 4, 2, 5, 3, 4, 4, 4]);
    expect(output.reviews[4]?.body).toMatch(/^I genuinely think/);
  });

  it("keeps no reviewer's name", async () => {
    const named = {
      data: [
        {
          data: {
            shelfMapping: {
              allProductReviews: {
                items: fixture.data[0]?.data.shelfMapping.allProductReviews.items.map((item) => ({
                  review: { ...item.review, reviewerName: "Somebody" },
                })),
              },
            },
          },
        },
      ],
    };
    const output = await appStoreReviews.run(input, answering(pageOf(named)));
    expect(JSON.stringify(output)).not.toContain("Somebody");
    expect(Object.keys(output.reviews[0] ?? {}).sort()).toEqual([
      "body",
      "date",
      "id",
      "rating",
      "title",
    ]);
  });

  it("finds the reviews by their shelf's key, wherever its section is", async () => {
    const [section] = fixture.data;
    const moved = { data: [{ data: { shelfMapping: { description: {} } } }, {}, section] };
    const output = await appStoreReviews.run(input, answering(pageOf(moved)));
    expect(output.reviews).toHaveLength(10);
  });

  it("throws the typed error on a page without the reviews", async () => {
    const empty = pageOf({ data: [{ data: { shelfMapping: { description: {} } } }] });
    await expect(appStoreReviews.run(input, answering(empty))).rejects.toMatchObject({
      name: "AppStoreReviewsError",
      message: "The store's page carries no reviews",
    });
  });

  it("throws the typed error on a page without server data", async () => {
    await expect(
      appStoreReviews.run(input, answering("<html><body>Not here</body></html>")),
    ).rejects.toBeInstanceOf(AppStoreReviewsError);
  });

  it("throws the typed error on malformed server data", async () => {
    const bad = pageOf({
      data: [{ data: { shelfMapping: { allProductReviews: { items: [{ review: { id: 1 } }] } } } }],
    });
    await expect(appStoreReviews.run(input, answering(bad))).rejects.toMatchObject({
      name: "AppStoreReviewsError",
      message: "The store's page data was malformed",
    });
    const broken = '<script id="serialized-server-data">{not json</script>';
    await expect(appStoreReviews.run(input, answering(broken))).rejects.toMatchObject({
      message: "The store's page data was malformed",
    });
  });

  it("throws the typed error when Apple refuses", async () => {
    await expect(appStoreReviews.run(input, answering("", 404))).rejects.toMatchObject({
      name: "AppStoreReviewsError",
      detail: { status: 404 },
    });
  });
});

describe("appStoreReviews.prefill", () => {
  it("takes the first competitor and the first country", () => {
    expect(
      appStoreReviews.prefill?.({
        countries: ["au", "nz"],
        appStoreId: "1",
        competitors: [
          { appStoreId: "2", name: "Two" },
          { appStoreId: "3", name: "Three" },
        ],
        terms: [],
      }),
    ).toEqual({ appId: "2", country: "au" });
  });

  it("fills nothing from an empty project", () => {
    expect(appStoreReviews.prefill?.({ countries: [], competitors: [], terms: [] })).toEqual({});
  });
});

describe("appStoreReviews.recordings", () => {
  it("replays the recorded page at the address the tool asks", async () => {
    const [recording] = (await appStoreReviews.recordings?.()) ?? [];
    expect(recording?.url).toBe("https://apps.apple.com/us/app/id1100568288?see-all=reviews");
    expect(recording?.contentType).toBe("text/html");
    expect(recording?.text).toBe(page);
  });
});
