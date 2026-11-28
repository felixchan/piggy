import type { Recording } from "@piggy/core";
import { API_URL } from "./connector.ts";

/** What every offer-code recording is, until the first live call replaces it. */
export const OFFER_CODES_RECORDED = "shaped from Apple's documentation, not yet recorded live";

/** The app, its monthly subscription (two active offers) and its yearly one (ten active, the limit). */
export const RECORDED_OFFER_APP = "6450000000";
export const RECORDED_MONTHLY = "6740000001";
export const RECORDED_YEARLY = "6740000002";

const fixture = async (loaded: Promise<{ default: unknown }>) => (await loaded).default;
const at = (path: string) => `${API_URL}${path}`;

/**
 * **Apple's offer-code replies, shaped from Apple's documentation, not yet
 * recorded live** (`fixtures/offer-codes/README.md`): the app's
 * subscription groups with their subscriptions, each subscription's offers
 * (the yearly's on two pages), an offer's custom codes, and what making an
 * offer, making a custom code and switching a custom code off answer.
 */
export const offerCodeRecordings = async (): Promise<Recording[]> => {
  const deactivated = await fixture(
    import("../fixtures/offer-codes/custom-code-deactivated.json", { with: { type: "json" } }),
  );
  return [
    {
      url: at(`/v1/apps/${RECORDED_OFFER_APP}/subscriptionGroups?include=subscriptions`),
      body: await fixture(
        import("../fixtures/offer-codes/subscription-groups.json", { with: { type: "json" } }),
      ),
    },
    {
      url: at(`/v1/subscriptions/${RECORDED_MONTHLY}/offerCodes`),
      body: await fixture(
        import("../fixtures/offer-codes/offer-codes-monthly.json", { with: { type: "json" } }),
      ),
    },
    {
      url: at(`/v1/subscriptions/${RECORDED_YEARLY}/offerCodes`),
      body: await fixture(
        import("../fixtures/offer-codes/offer-codes-yearly-1.json", { with: { type: "json" } }),
      ),
    },
    {
      url: at(`/v1/subscriptions/${RECORDED_YEARLY}/offerCodes?cursor=Ng`),
      body: await fixture(
        import("../fixtures/offer-codes/offer-codes-yearly-2.json", { with: { type: "json" } }),
      ),
    },
    {
      url: at("/v1/subscriptionOfferCodes"),
      status: 201,
      body: await fixture(
        import("../fixtures/offer-codes/offer-code-created.json", { with: { type: "json" } }),
      ),
    },
    {
      url: at("/v1/subscriptionOfferCodes/oc-0001/customCodes"),
      body: await fixture(
        import("../fixtures/offer-codes/custom-codes.json", { with: { type: "json" } }),
      ),
    },
    {
      url: at("/v1/subscriptionOfferCodeCustomCodes"),
      status: 201,
      body: await fixture(
        import("../fixtures/offer-codes/custom-code-created.json", { with: { type: "json" } }),
      ),
    },
    { url: at("/v1/subscriptionOfferCodeCustomCodes/occ-0001"), body: deactivated },
  ];
};

/** Apple refusing a custom code already used, in its documented error body; shaped, not recorded. */
export const refusedCustomCode = async (): Promise<Recording> => ({
  url: at("/v1/subscriptionOfferCodeCustomCodes"),
  status: 409,
  body: await fixture(
    import("../fixtures/offer-codes/custom-code-refused.json", { with: { type: "json" } }),
  ),
});
