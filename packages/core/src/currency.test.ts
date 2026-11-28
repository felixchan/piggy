import { describe, expect, it } from "vitest";
import { Currency, formatCents, formatMoney, minorDigits } from "./currency.ts";
import { currencyRefusal } from "./importer.ts";
import { currencyOf } from "./project.ts";

describe("a currency", () => {
  it("is an ISO 4217 code Intl knows, upper-cased", () => {
    expect(Currency.parse(" eur ")).toBe("EUR");
    expect(Currency.safeParse("DOLLARS").success).toBe(false);
  });

  it("says how many digits follow the point", () => {
    expect(minorDigits("USD")).toBe(2);
    expect(minorDigits("JPY")).toBe(0);
  });

  it("writes money signed with a minus, from units or from hundredths", () => {
    expect(formatMoney(844.41, "USD")).toBe("$844.41");
    expect(formatCents(-340, "USD")).toBe("−$3.40");
    expect(formatCents(123456, "EUR")).toBe("€1,234.56");
  });

  it("is a project's own, or US dollars", () => {
    expect(currencyOf({})).toBe("USD");
    expect(currencyOf({ currency: "EUR" })).toBe("EUR");
  });
});

describe("an importer's currencies", () => {
  it("refuse a project in another, naming both; one that reports no money imports anywhere", () => {
    const revenueCat = { title: "RevenueCat", currencies: ["USD"] };
    expect(currencyRefusal(revenueCat, "USD")).toBeNull();
    expect(currencyRefusal(revenueCat, "EUR")).toBe(
      "RevenueCat reports money in USD, and this project's currency is EUR: Piggy doesn't convert between them.",
    );
    expect(currencyRefusal({ title: "Search Console", currencies: [] }, "EUR")).toBeNull();
  });
});
