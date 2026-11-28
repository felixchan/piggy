import { Day } from "@piggy/core";
import { z } from "zod";
import { type AppleContext, AppleResponseError, appleApi } from "./api.ts";

/*
 * Apple's subscription offer codes, through the App Store Connect API, as
 * its documentation read on 2026-10-30. No call has been made live yet: the recordings are shaped from
 * the documentation. Piggy makes one offer per project and each
 * creator's custom code inside it; it never switches an offer
 * off, only a creator's code when their deal ends.
 */

/** An offer's length, and the days Piggy counts it as, to hold a free offer to its ceiling. */
export const offerDurations = {
  THREE_DAYS: 3,
  ONE_WEEK: 7,
  TWO_WEEKS: 14,
  ONE_MONTH: 30,
  TWO_MONTHS: 60,
  THREE_MONTHS: 90,
  SIX_MONTHS: 180,
  ONE_YEAR: 365,
} as const;
export type OfferDuration = keyof typeof offerDurations;
const keysOf = <T extends object>(table: T) => Object.keys(table) as [keyof T & string];

export const OfferMode = z.enum(["PAY_AS_YOU_GO", "PAY_UP_FRONT", "FREE_TRIAL"]);
export type OfferMode = z.infer<typeof OfferMode>;
export const CustomerEligibility = z.enum(["NEW", "EXISTING", "EXPIRED"]);
export type CustomerEligibility = z.infer<typeof CustomerEligibility>;
export const OfferEligibility = z.enum(["STACK_WITH_INTRO_OFFERS", "REPLACE_INTRO_OFFERS"]);
export type OfferEligibility = z.infer<typeof OfferEligibility>;

/**
 * **Piggy's own limits, checked before Apple is asked** (the free
 * ceiling is the owner's). Values, never constants in the checks: a
 * caller may pass others.
 */
export interface OfferCodeLimits {
  /** Active offers on one subscription: Apple allows ten. */
  activeOffersPerSubscription: number;
  /** A custom code's longest, in letters and digits. */
  customCodeLength: number;
  /** A free offer's longest, in days (`offerDurations` × periods). */
  freeOfferDays: number;
}

export const offerCodeLimits: OfferCodeLimits = {
  activeOffersPerSubscription: 10,
  customCodeLength: 64,
  freeOfferDays: 90,
};

/** Piggy refused before asking Apple: which limit, and why in a sentence. */
export class OfferCodeRefused extends Error {
  override readonly name = "OfferCodeRefused";
  constructor(
    readonly limit: keyof OfferCodeLimits,
    message: string,
  ) {
    super(message);
  }
}

// The replies, only the fields read.

const SubscriptionGroup = z.object({ id: z.string(), type: z.literal("subscriptionGroups") });
const Included = z.object({
  id: z.string(),
  type: z.string(),
  attributes: z.record(z.string(), z.unknown()).optional(),
});
const SubscriptionAttributes = z.object({
  name: z.string(),
  productId: z.string(),
  subscriptionPeriod: z.string().nullish(),
});

const OfferCodeAttributes = z.object({
  name: z.string(),
  active: z.boolean(),
  duration: z.enum(keysOf(offerDurations)),
  offerMode: OfferMode,
});
const OfferCode = z.object({ id: z.string(), attributes: OfferCodeAttributes });
const CustomCode = z.object({
  id: z.string(),
  attributes: z.object({
    customCode: z.string(),
    numberOfCodes: z.number(),
    expirationDate: Day.nullish(),
    active: z.boolean(),
  }),
});

/** A subscription of the app: what an offer is made on. */
export interface Subscription {
  id: string;
  productId: string;
  name: string;
  /** Apple's `subscriptionPeriod` (`ONE_MONTH`, `ONE_YEAR`, …), when it says. */
  period: string | null;
}

export interface Offer {
  id: string;
  name: string;
  active: boolean;
  duration: OfferDuration;
  offerMode: OfferMode;
}

export interface CustomCodeMade {
  id: string;
  customCode: string;
  numberOfCodes: number;
  expirationDate: Day | null;
  active: boolean;
}

/** What an offer's prices are: a free offer's territories alone, a paid one's price point in each. */
export type OfferPrices =
  | { offerMode: "FREE_TRIAL"; territories: readonly string[] }
  | {
      offerMode: "PAY_AS_YOU_GO" | "PAY_UP_FRONT";
      prices: readonly { territory: string; pricePointId: string }[];
    };

export type NewOffer = {
  subscriptionId: string;
  /** The reference name RevenueCat reports as `offer_code`: the program's `partners`. */
  name: string;
  customerEligibilities: readonly CustomerEligibility[];
  offerEligibility: OfferEligibility;
  duration: OfferDuration;
  numberOfPeriods: number;
  autoRenewEnabled?: boolean;
} & OfferPrices;

export interface NewCustomCode {
  offerId: string;
  /** The word people type: letters and digits. */
  customCode: string;
  /** How many may redeem it. Piggy sets no expiry: a code ends when its creator's deal does. */
  numberOfCodes: number;
}

/** Apple's resource type for a custom code: what switching one off patches. */
const CUSTOM_CODES = "subscriptionOfferCodeCustomCodes";

export type OfferCodesContext = AppleContext;

/**
 * **Apple's offer codes:** the app's subscriptions, each one's offers and
 * an offer's custom codes; making an offer, making a custom code, and
 * switching a custom code off.
 * Every call is signed with the connector's token. Piggy's own limits
 * (`limits`) are checked before Apple is asked, and an eleventh active
 * offer on a subscription is refused by counting its offers first.
 */
export const offerCodes = (ctx: OfferCodesContext, limits: OfferCodeLimits = offerCodeLimits) => {
  const api = appleApi(ctx);

  const offers = async (subscriptionId: string): Promise<Offer[]> =>
    (
      await api.list(OfferCode, `/v1/subscriptions/${subscriptionId}/offerCodes`, Included)
    ).data.map(({ id, attributes }) => ({ id, ...attributes }));

  return {
    /** The app's subscriptions, every group's. */
    subscriptions: async (appId: string): Promise<Subscription[]> => {
      const { included } = await api.list(
        SubscriptionGroup,
        `/v1/apps/${appId}/subscriptionGroups?include=subscriptions`,
        Included,
      );
      return included
        .filter((resource) => resource.type === "subscriptions")
        .map(({ id, attributes }) => {
          const read = SubscriptionAttributes.safeParse(attributes);
          if (!read.success) {
            throw new AppleResponseError(
              `App Store Connect's subscription ${id} isn't what Piggy reads: ${z.prettifyError(read.error)}`,
            );
          }
          const { name, productId, subscriptionPeriod } = read.data;
          return { id, productId, name, period: subscriptionPeriod ?? null };
        });
    },

    /** A subscription's offers, active or not. */
    offers,

    /**
     * Makes an offer. A free one is held to `freeOfferDays`, and sends each
     * territory alone, with no price point (unconfirmed: the first live
     * call says whether Apple wants one). Refused before the request when
     * the subscription already has its active offers' limit.
     */
    createOffer: async (offer: NewOffer): Promise<Offer> => {
      const days = offerDurations[offer.duration] * offer.numberOfPeriods;
      if (offer.offerMode === "FREE_TRIAL" && days > limits.freeOfferDays) {
        throw new OfferCodeRefused(
          "freeOfferDays",
          `A free offer runs at most ${limits.freeOfferDays} days; ${offer.numberOfPeriods} × ${offer.duration} is ${days}.`,
        );
      }
      const active = (await offers(offer.subscriptionId)).filter((o) => o.active).length;
      if (active >= limits.activeOffersPerSubscription) {
        throw new OfferCodeRefused(
          "activeOffersPerSubscription",
          `The subscription already has ${active} active offers, its limit of ${limits.activeOffersPerSubscription}: deactivate one first.`,
        );
      }
      const prices =
        offer.offerMode === "FREE_TRIAL"
          ? offer.territories.map((territory) => ({ territory, pricePointId: undefined }))
          : offer.prices;
      const priceId = (territory: string) => `\${price-${territory}}`;
      const { data } = await api.json(
        z.object({ data: OfferCode }),
        "POST",
        "/v1/subscriptionOfferCodes",
        {
          data: {
            type: "subscriptionOfferCodes",
            attributes: {
              name: offer.name,
              customerEligibilities: offer.customerEligibilities,
              offerEligibility: offer.offerEligibility,
              duration: offer.duration,
              offerMode: offer.offerMode,
              numberOfPeriods: offer.numberOfPeriods,
              ...(offer.autoRenewEnabled === undefined
                ? {}
                : { autoRenewEnabled: offer.autoRenewEnabled }),
            },
            relationships: {
              subscription: { data: { type: "subscriptions", id: offer.subscriptionId } },
              prices: {
                data: prices.map(({ territory }) => ({
                  type: "subscriptionOfferCodePrices",
                  id: priceId(territory),
                })),
              },
            },
          },
          included: prices.map(({ territory, pricePointId }) => ({
            type: "subscriptionOfferCodePrices",
            id: priceId(territory),
            relationships: {
              territory: { data: { type: "territories", id: territory } },
              ...(pricePointId === undefined
                ? {}
                : {
                    subscriptionPricePoint: {
                      data: { type: "subscriptionPricePoints", id: pricePointId },
                    },
                  }),
            },
          })),
        },
      );
      return { id: data.id, ...data.attributes };
    },

    /** An offer's custom codes, active or not: what a retry reads before making one. */
    customCodes: async (offerId: string): Promise<CustomCodeMade[]> =>
      (
        await api.list(CustomCode, `/v1/subscriptionOfferCodes/${offerId}/customCodes`, Included)
      ).data.map(({ id, attributes }) => ({
        id,
        ...attributes,
        expirationDate: attributes.expirationDate ?? null,
      })),

    /** Makes a custom code (a creator's word) in an offer, with its redemption cap. */
    createCustomCode: async ({
      offerId,
      customCode,
      numberOfCodes,
    }: NewCustomCode): Promise<CustomCodeMade> => {
      if (!/^[A-Za-z0-9]+$/.test(customCode) || customCode.length > limits.customCodeLength) {
        throw new OfferCodeRefused(
          "customCodeLength",
          `A custom code is letters and digits, at most ${limits.customCodeLength}; "${customCode}" isn't.`,
        );
      }
      const { data } = await api.json(
        z.object({ data: CustomCode }),
        "POST",
        "/v1/subscriptionOfferCodeCustomCodes",
        {
          data: {
            type: "subscriptionOfferCodeCustomCodes",
            attributes: { customCode, numberOfCodes },
            relationships: {
              offerCode: { data: { type: "subscriptionOfferCodes", id: offerId } },
            },
          },
        },
      );
      return {
        id: data.id,
        ...data.attributes,
        expirationDate: data.attributes.expirationDate ?? null,
      };
    },

    /** Switches off a custom code (a creator's word, when their deal ends): `active: false`, for good. */
    deactivateCustomCode: async (id: string): Promise<void> => {
      await api.call("PATCH", `/v1/${CUSTOM_CODES}/${id}`, {
        data: { type: CUSTOM_CODES, id, attributes: { active: false } },
      });
    },
  };
};

export type OfferCodes = ReturnType<typeof offerCodes>;
