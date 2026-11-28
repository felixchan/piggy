import type { Recording } from "@piggy/core";
import { freePeriodKeys, freePeriods } from "@piggy/creators";
import { replayFetch } from "@piggy/fetch";
import { exportPKCS8, generateKeyPair } from "jose";
import { describe, expect, it } from "vitest";
import { AppleRefused } from "./api.ts";
import { AppStoreConnectSecret } from "./connector.ts";
import {
  OFFER_CODES_RECORDED,
  offerCodeRecordings,
  RECORDED_MONTHLY,
  RECORDED_OFFER_APP,
  RECORDED_YEARLY,
  refusedCustomCode,
} from "./offer-codes.recordings.ts";
import {
  type NewOffer,
  OfferCodeRefused,
  offerCodeLimits,
  offerCodes,
  offerDurations,
} from "./offer-codes.ts";

const keys = await generateKeyPair("ES256", { extractable: true });
const secret = AppStoreConnectSecret.parse({ privateKey: await exportPKCS8(keys.privateKey) });
const settings = { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34" };
const API = "https://api.appstoreconnect.apple.com";

/** The client over recordings, keeping every request it made. */
const client = async (recordings?: Recording[]) => {
  const replies = replayFetch(recordings ?? (await offerCodeRecordings()));
  const asked: { method: string; url: string; body: unknown; authorization: string | null }[] = [];
  const fetch = (async (input, init) => {
    asked.push({
      method: init?.method ?? "GET",
      url: String(input),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      authorization: new Headers(init?.headers).get("authorization"),
    });
    return replies(input, init);
  }) as typeof globalThis.fetch;
  const codes = offerCodes({
    settings,
    secret,
    fetch,
    signal: new AbortController().signal,
  });
  return { codes, asked };
};

const freeMonth: NewOffer = {
  subscriptionId: RECORDED_MONTHLY,
  name: "summer-trial",
  customerEligibilities: ["NEW", "EXPIRED"],
  offerEligibility: "STACK_WITH_INTRO_OFFERS",
  duration: "ONE_MONTH",
  numberOfPeriods: 1,
  offerMode: "FREE_TRIAL",
  territories: ["USA", "AUS"],
};

describe("the recordings", () => {
  it("say what they are", () => {
    expect(OFFER_CODES_RECORDED).toBe("shaped from Apple's documentation, not yet recorded live");
  });
});

describe("reading", () => {
  it("lists the app's subscriptions from its groups, every call signed", async () => {
    const { codes, asked } = await client();
    expect(await codes.subscriptions(RECORDED_OFFER_APP)).toEqual([
      {
        id: "6740000001",
        productId: "tidewise.monthly",
        name: "Tidewise Monthly",
        period: "ONE_MONTH",
      },
      {
        id: "6740000002",
        productId: "tidewise.yearly",
        name: "Tidewise Yearly",
        period: "ONE_YEAR",
      },
    ]);
    expect(asked).toEqual([
      {
        method: "GET",
        url: `${API}/v1/apps/6450000000/subscriptionGroups?include=subscriptions`,
        body: undefined,
        authorization: expect.stringMatching(/^Bearer ey/),
      },
    ]);
  });

  it("lists a subscription's offers, page after page", async () => {
    const { codes, asked } = await client();
    expect(await codes.offers(RECORDED_MONTHLY)).toEqual([
      {
        id: "oc-0001",
        name: "partners",
        active: true,
        duration: "ONE_MONTH",
        offerMode: "FREE_TRIAL",
      },
      {
        id: "oc-0002",
        name: "winter-sale",
        active: true,
        duration: "ONE_MONTH",
        offerMode: "FREE_TRIAL",
      },
      {
        id: "oc-0003",
        name: "spring-launch",
        active: false,
        duration: "TWO_WEEKS",
        offerMode: "FREE_TRIAL",
      },
    ]);
    const yearly = await codes.offers(RECORDED_YEARLY);
    expect([yearly.length, yearly.filter((o) => o.active).length]).toEqual([11, 10]);
    expect(asked.map((a) => a.url).slice(1)).toEqual([
      `${API}/v1/subscriptions/6740000002/offerCodes`,
      `${API}/v1/subscriptions/6740000002/offerCodes?cursor=Ng`,
    ]);
  });
});

describe("an offer's codes", () => {
  it("lists its custom codes, for a retry to read first", async () => {
    const { codes, asked } = await client();
    expect(await codes.customCodes("oc-0001")).toEqual([
      {
        id: "occ-0001",
        customCode: "MAYA",
        numberOfCodes: 25000,
        expirationDate: null,
        active: true,
      },
    ]);
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      `GET ${API}/v1/subscriptionOfferCodes/oc-0001/customCodes`,
    ]);
  });
});

describe("making an offer", () => {
  it("counts the active offers first, then sends a free offer's territories alone", async () => {
    const { codes, asked } = await client();
    expect(await codes.createOffer(freeMonth)).toEqual({
      id: "oc-0200",
      name: "summer-trial",
      active: true,
      duration: "ONE_MONTH",
      offerMode: "FREE_TRIAL",
    });
    expect(asked.map((a) => `${a.method} ${a.url}`)).toEqual([
      `GET ${API}/v1/subscriptions/6740000001/offerCodes`,
      `POST ${API}/v1/subscriptionOfferCodes`,
    ]);
    expect(asked[1]?.body).toEqual({
      data: {
        type: "subscriptionOfferCodes",
        attributes: {
          name: "summer-trial",
          customerEligibilities: ["NEW", "EXPIRED"],
          offerEligibility: "STACK_WITH_INTRO_OFFERS",
          duration: "ONE_MONTH",
          offerMode: "FREE_TRIAL",
          numberOfPeriods: 1,
        },
        relationships: {
          subscription: { data: { type: "subscriptions", id: "6740000001" } },
          prices: {
            data: [
              { type: "subscriptionOfferCodePrices", id: "${price-USA}" },
              { type: "subscriptionOfferCodePrices", id: "${price-AUS}" },
            ],
          },
        },
      },
      included: [
        {
          type: "subscriptionOfferCodePrices",
          id: "${price-USA}",
          relationships: { territory: { data: { type: "territories", id: "USA" } } },
        },
        {
          type: "subscriptionOfferCodePrices",
          id: "${price-AUS}",
          relationships: { territory: { data: { type: "territories", id: "AUS" } } },
        },
      ],
    });
  });

  it("sends a paid offer's price point in each territory, and auto-renewal when given", async () => {
    const { codes, asked } = await client();
    await codes.createOffer({
      ...freeMonth,
      offerMode: "PAY_UP_FRONT",
      duration: "THREE_MONTHS",
      autoRenewEnabled: false,
      prices: [
        {
          territory: "USA",
          pricePointId: "eyJzIjoiNjc0MDAwMDAwMSIsInQiOiJVU0EiLCJwIjoiMTAwMTAifQ",
        },
      ],
    });
    const body = asked[1]?.body as { data: { attributes: unknown }; included: unknown[] };
    expect(body.data.attributes).toMatchObject({
      offerMode: "PAY_UP_FRONT",
      autoRenewEnabled: false,
    });
    expect(body.included).toEqual([
      {
        type: "subscriptionOfferCodePrices",
        id: "${price-USA}",
        relationships: {
          territory: { data: { type: "territories", id: "USA" } },
          subscriptionPricePoint: {
            data: {
              type: "subscriptionPricePoints",
              id: "eyJzIjoiNjc0MDAwMDAwMSIsInQiOiJVU0EiLCJwIjoiMTAwMTAifQ",
            },
          },
        },
      },
    ]);
  });

  it("refuses an eleventh active offer before asking Apple to make it", async () => {
    const { codes, asked } = await client();
    const eleventh = codes.createOffer({ ...freeMonth, subscriptionId: RECORDED_YEARLY });
    await expect(eleventh).rejects.toThrow(OfferCodeRefused);
    await expect(eleventh).rejects.toMatchObject({ limit: "activeOffersPerSubscription" });
    expect(asked.every((a) => a.method === "GET")).toBe(true);
  });

  it("takes every free period the creator program offers, each within the free ceiling", () => {
    for (const key of freePeriodKeys) {
      expect([key, offerDurations[key]]).toEqual([key, freePeriods[key].days]);
      expect(offerDurations[key]).toBeLessThanOrEqual(offerCodeLimits.freeOfferDays);
    }
  });

  it("refuses a free offer longer than 90 days before any request", async () => {
    const { codes, asked } = await client();
    await expect(codes.createOffer({ ...freeMonth, duration: "SIX_MONTHS" })).rejects.toMatchObject(
      {
        name: "OfferCodeRefused",
        limit: "freeOfferDays",
      },
    );
    await expect(
      codes.createOffer({ ...freeMonth, duration: "ONE_MONTH", numberOfPeriods: 4 }),
    ).rejects.toThrow("A free offer runs at most 90 days; 4 × ONE_MONTH is 120.");
    expect(asked).toEqual([]);
    // Three months is the ceiling, and passes.
    await expect(
      codes.createOffer({ ...freeMonth, duration: "THREE_MONTHS" }),
    ).resolves.toBeDefined();
  });
});

describe("codes", () => {
  it("makes a custom code with its redemption cap and no expiry, letters and digits only, at most 64", async () => {
    const { codes, asked } = await client();
    expect(
      await codes.createCustomCode({
        offerId: "oc-0200",
        customCode: "NOVA",
        numberOfCodes: 25_000,
      }),
    ).toEqual({
      id: "occ-0001",
      customCode: "NOVA",
      numberOfCodes: 25_000,
      expirationDate: null,
      active: true,
    });
    expect(asked[0]?.body).toEqual({
      data: {
        type: "subscriptionOfferCodeCustomCodes",
        attributes: { customCode: "NOVA", numberOfCodes: 25_000 },
        relationships: { offerCode: { data: { type: "subscriptionOfferCodes", id: "oc-0200" } } },
      },
    });
    for (const customCode of ["MAYA-1", "", "A".repeat(65)]) {
      await expect(
        codes.createCustomCode({ offerId: "oc-0200", customCode, numberOfCodes: 100 }),
      ).rejects.toMatchObject({ limit: "customCodeLength" });
    }
    expect(asked).toHaveLength(1);
    await expect(
      codes.createCustomCode({
        offerId: "oc-0200",
        customCode: "A".repeat(64),
        numberOfCodes: 100,
      }),
    ).resolves.toBeDefined();
  });

  it("switches off a custom code with active: false, and nothing else", async () => {
    const { codes, asked } = await client();
    await codes.deactivateCustomCode("occ-0001");
    expect(asked.map((a) => [a.method, a.url, a.body])).toEqual([
      [
        "PATCH",
        `${API}/v1/subscriptionOfferCodeCustomCodes/occ-0001`,
        {
          data: {
            type: "subscriptionOfferCodeCustomCodes",
            id: "occ-0001",
            attributes: { active: false },
          },
        },
      ],
    ]);
    expect("deactivate" in codes).toBe(false);
  });
});

describe("Apple's errors", () => {
  it("are typed, carrying Apple's status, code, title and detail", async () => {
    const { codes } = await client([await refusedCustomCode()]);
    const refused = await codes
      .createCustomCode({ offerId: "oc-0001", customCode: "MAYA", numberOfCodes: 100 })
      .catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(AppleRefused);
    expect(refused).toMatchObject({
      status: 409,
      code: "ENTITY_ERROR.ATTRIBUTE.INVALID.DUPLICATE",
      title: "The provided entity includes an attribute with a value that has already been used",
      detail: "The custom code 'MAYA' is already in use.",
      message:
        "App Store Connect answered 409: The provided entity includes an attribute with a value that has already been used The custom code 'MAYA' is already in use.",
    });
  });
});
