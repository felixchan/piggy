import { describe, expect, it } from "vitest";
import { programCurrencyRefusal } from "./creators.ts";
import { filled, payCurrencyRefusal, type YearEndForm, yearEndOf } from "./provider.ts";

describe("a program's currency", () => {
  it("runs a program only in a currency of two minor digits", () => {
    expect(programCurrencyRefusal("USD")).toBeNull();
    expect(programCurrencyRefusal("EUR")).toBeNull();
    expect(programCurrencyRefusal("JPY")).toBe(
      "The creator program keeps its money in hundredths, and JPY has 0 digits after the point: a project in JPY can't run one.",
    );
  });

  it("is paid only by a provider that pays in it, said in one sentence naming both", () => {
    const provider = { title: "Mercury", currencies: ["USD"] };
    expect(payCurrencyRefusal(provider, "USD")).toBeNull();
    expect(payCurrencyRefusal(provider, "EUR")).toBe(
      "Mercury pays in USD, and this project's currency is EUR: Piggy doesn't convert between them.",
    );
  });
});

describe("a provider's words", () => {
  it("fill their names, and leave a name they aren't given", () => {
    expect(
      filled("paid {threshold} or more in {year}", { threshold: "$2,000.00", year: "2026" }),
    ).toBe("paid $2,000.00 or more in 2026");
    expect(filled("{provider} files {form}", { provider: "Mercury" })).toBe("Mercury files {form}");
  });
});

describe("the year-end form", () => {
  const form = { defaultThresholdCents: 200_000 } as YearEndForm;

  it("is filed at the program's threshold, or the form's own; never for a provider with none", () => {
    expect(yearEndOf({ taxThresholdCents: null }, { yearEnd: form })).toEqual({
      form,
      thresholdCents: 200_000,
    });
    expect(yearEndOf({ taxThresholdCents: 5000 }, { yearEnd: form })?.thresholdCents).toBe(5000);
    expect(yearEndOf({ taxThresholdCents: 5000 }, { yearEnd: null })).toBeNull();
  });
});
