import { DeliveryRefused, EventRow } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { eventTypes, keptTypes, receive } from "./events.ts";

const PURCHASED = 1_793_000_000_000;
const MADE = PURCHASED + 60_000;
const EXPIRES = PURCHASED + 7 * 86_400_000;

/**
 * One webhook delivery as RevenueCat's "Event Types and Fields" page lays
 * it out, carrying everything about the person the ledger must never keep.
 */
const delivery = (event: Record<string, unknown>) => ({
  api_version: "1.0",
  event: {
    aliases: ["jane.roe@example.com", "$RCAnonymousID:alias"],
    app_id: "app1a2b3c4",
    app_user_id: "$RCAnonymousID:4f0c2a9d",
    commission_percentage: 0.15,
    country_code: "US",
    currency: "USD",
    entitlement_id: "pro",
    entitlement_ids: ["pro"],
    environment: "PRODUCTION",
    event_timestamp_ms: MADE,
    expiration_at_ms: EXPIRES,
    id: "EVT-1",
    is_family_share: false,
    offer_code: null,
    original_app_user_id: "jane.roe@example.com",
    original_transaction_id: "2000000700000001",
    period_type: "NORMAL",
    presented_offering_id: "default",
    price: 9.99,
    price_in_purchased_currency: 9.99,
    product_id: "tidewise.monthly",
    purchased_at_ms: PURCHASED,
    store: "APP_STORE",
    subscriber_attributes: {
      $email: { updated_at_ms: PURCHASED, value: "jane.roe@example.com" },
      $displayName: { updated_at_ms: PURCHASED, value: "Jane Roe" },
    },
    takehome_percentage: 0.85,
    tax_percentage: 0,
    transaction_id: "2000000700000042",
    type: "INITIAL_PURCHASE",
    ...event,
  },
});

const rowOf = (event: Record<string, unknown>) => {
  const { rows, skipped } = receive(delivery(event));
  expect(skipped).toEqual([]);
  expect(rows).toHaveLength(1);
  return EventRow.parse(rows[0]);
};

describe("the mapping, row by row", () => {
  // The table: RevenueCat's type, the fields that decide, the ledger's type, its id.
  const table: [string, Record<string, unknown>, string, string][] = [
    [
      "INITIAL_PURCHASE",
      { period_type: "TRIAL", price: 0 },
      "trial_started",
      "txn:2000000700000042",
    ],
    // An offer code's free month, whatever its period: it paid nothing.
    [
      "INITIAL_PURCHASE",
      { period_type: "NORMAL", price: 0 },
      "trial_started",
      "txn:2000000700000042",
    ],
    ["INITIAL_PURCHASE", {}, "purchased", "txn:2000000700000042"],
    ["NON_RENEWING_PURCHASE", {}, "purchased", "txn:2000000700000042"],
    ["RENEWAL", { is_trial_conversion: true }, "trial_converted", "txn:2000000700000042"],
    ["RENEWAL", { is_trial_conversion: false }, "renewed", "txn:2000000700000042"],
    ["RENEWAL", {}, "renewed", "txn:2000000700000042"],
    ["CANCELLATION", { cancel_reason: "CUSTOMER_SUPPORT", price: -9.99 }, "refunded", "evt:EVT-1"],
    [
      "CANCELLATION",
      { period_type: "TRIAL", cancel_reason: "UNSUBSCRIBE" },
      "trial_cancelled",
      "evt:EVT-1",
    ],
    ["CANCELLATION", { cancel_reason: "UNSUBSCRIBE" }, "cancelled", "evt:EVT-1"],
    ["CANCELLATION", { cancel_reason: "BILLING_ERROR" }, "cancelled", "evt:EVT-1"],
    ["UNCANCELLATION", {}, "uncancelled", "evt:EVT-1"],
    ["EXPIRATION", { expiration_reason: "UNSUBSCRIBE" }, "expired", "evt:EVT-1"],
    ["BILLING_ISSUE", { grace_period_expiration_at_ms: null }, "billing_issue", "evt:EVT-1"],
    ["PRODUCT_CHANGE", { new_product_id: "tidewise.yearly" }, "product_changed", "evt:EVT-1"],
  ];

  it.each(table)("%s %o is %s, as %s", (type, fields, ledgerType, eventId) => {
    const row = rowOf({ type, ...fields });
    expect(row).toMatchObject({ type: ledgerType, eventId });
  });

  it("covers every type the table names, and declares each ledger type it writes", () => {
    expect(new Set(table.map(([type]) => type))).toEqual(new Set(Object.keys(eventTypes)));
    expect(new Set(table.map(([, , ledgerType]) => ledgerType))).toEqual(new Set(keptTypes));
  });

  it("keeps a transaction's fields: the subscriber, product, period, price, proceeds, country, store, environment, times", () => {
    expect(rowOf({ type: "RENEWAL", period_type: "INTRO", price: 4.99 })).toEqual({
      kind: "event",
      eventId: "txn:2000000700000042",
      subscriber: "$RCAnonymousID:4f0c2a9d",
      type: "renewed",
      product: "tidewise.monthly",
      period: "intro",
      price: 4.99,
      // 4.99 × (1 − 0 − 0.15) = 4.2415 → 4.24.
      proceeds: 4.24,
      country: "US",
      store: "app_store",
      environment: "production",
      occurredAt: new Date(PURCHASED),
      expiresAt: new Date(EXPIRES),
      offer: null,
      campaign: null,
    });
  });

  it("dates any other event when RevenueCat made it, and keeps a refund's negative price", () => {
    const refund = rowOf({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", price: -9.99 });
    expect(refund).toMatchObject({ occurredAt: new Date(MADE), price: -9.99 });
  });

  it("keeps sandbox events, as sandbox, and RevenueCat's five periods", () => {
    expect(rowOf({ environment: "SANDBOX" }).environment).toBe("sandbox");
    const periods = ["TRIAL", "INTRO", "NORMAL", "PROMOTIONAL", "PREPAID"].map(
      (period_type) => rowOf({ type: "UNCANCELLATION", period_type }).period,
    );
    expect(periods).toEqual(["trial", "intro", "normal", "promotional", "prepaid"]);
  });

  it("leaves what RevenueCat may null as null", () => {
    const row = rowOf({
      type: "EXPIRATION",
      product_id: null,
      period_type: null,
      price: null,
      country_code: null,
      store: undefined,
      expiration_at_ms: null,
    });
    expect(row).toMatchObject({
      product: null,
      period: null,
      price: null,
      country: null,
      store: null,
      expiresAt: null,
    });
  });
});

describe("the money and the creator", () => {
  it("makes an offer code's free start a trial, with its offer", () => {
    const row = rowOf({
      type: "INITIAL_PURCHASE",
      period_type: "NORMAL",
      price: 0,
      offer_code: "partners",
    });
    expect(row).toMatchObject({ type: "trial_started", offer: "partners", proceeds: 0 });
  });

  it("computes a renewal's proceeds from the tax and the commission, half to even to the cent", () => {
    // 9.99 × (1 − 0.10 − 0.15) = 7.4925 → 7.49.
    const renewal = { type: "RENEWAL", tax_percentage: 0.1, commission_percentage: 0.15 };
    expect(rowOf({ ...renewal, price: 9.99 }).proceeds).toBe(7.49);
    // 3.30 × 0.75 = 2.475 exactly: a half, to the even cent, 2.48 (the doubles would say 2.47).
    expect(rowOf({ ...renewal, price: 3.3 }).proceeds).toBe(2.48);
  });

  it("refuses a percent where a fraction belongs, and never guesses a missing one", () => {
    expect(() => receive(delivery({ type: "RENEWAL", commission_percentage: 15 }))).toThrow(
      /commission_percentage/,
    );
    expect(() => receive(delivery({ type: "RENEWAL", tax_percentage: -0.1 }))).toThrow(
      DeliveryRefused,
    );
    expect(rowOf({ type: "RENEWAL", tax_percentage: null }).proceeds).toBeNull();
    expect(rowOf({ type: "RENEWAL", commission_percentage: undefined }).proceeds).toBeNull();
    expect(rowOf({ type: "RENEWAL", price: null }).proceeds).toBeNull();
  });

  it("keeps a refund's proceeds negative", () => {
    // −9.99 × 0.85 = −8.4915 → −8.49.
    const refund = rowOf({ type: "CANCELLATION", cancel_reason: "CUSTOMER_SUPPORT", price: -9.99 });
    expect(refund).toMatchObject({ type: "refunded", price: -9.99, proceeds: -8.49 });
  });

  it("keeps the creator's word, lower-cased, and no other attribute", () => {
    const row = rowOf({
      type: "RENEWAL",
      subscriber_attributes: {
        $campaign: { updated_at_ms: PURCHASED, value: "  Luna " },
        $email: { updated_at_ms: PURCHASED, value: "jane.roe@example.com" },
        $displayName: { updated_at_ms: PURCHASED, value: "Jane Roe" },
        favourite_tide: { updated_at_ms: PURCHASED, value: "spring" },
      },
    });
    expect(row.campaign).toBe("luna");
    const kept = JSON.stringify(row);
    for (const word of ["jane.roe@example.com", "Jane Roe", "spring", "$email", "favourite_tide"]) {
      expect(kept).not.toContain(word);
    }
    // A blank word, or none, is no word.
    for (const value of [" ", null]) {
      const attributes = { $campaign: { updated_at_ms: PURCHASED, value } };
      expect(rowOf({ type: "RENEWAL", subscriber_attributes: attributes }).campaign).toBeNull();
    }
  });
});

describe("what is not kept", () => {
  it("is TEST and every type the table doesn't name, counted as skipped", () => {
    for (const type of ["TEST", "TRANSFER", "SUBSCRIPTION_PAUSED", "EXPERIMENT_ENROLLMENT"]) {
      expect(receive(delivery({ type }))).toEqual({ rows: [], skipped: [type] });
    }
  });

  it("is anything about the person: no email, name, alias or original id in a row", () => {
    const { rows } = receive(delivery({}));
    const kept = JSON.stringify(rows);
    for (const word of ["jane.roe@example.com", "Jane Roe", "alias", "subscriber_attributes"]) {
      expect(kept).not.toContain(word);
    }
  });

  it("is a body that isn't a RevenueCat event, or a kept one without what its row needs", () => {
    expect(() => receive({ hello: "world" })).toThrow(DeliveryRefused);
    expect(() => receive(delivery({ app_user_id: null }))).toThrow(DeliveryRefused);
    expect(() => receive(delivery({ environment: "STAGING" }))).toThrow(DeliveryRefused);
    expect(() => receive(delivery({ transaction_id: null }))).toThrow(/no transaction_id/);
    // A refused event's message names fields, never their values.
    expect(() => receive(delivery({ app_user_id: 7 }))).toThrow(/app_user_id/);
  });
});
