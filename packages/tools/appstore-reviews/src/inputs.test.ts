import { describe, expect, it } from "vitest";
import { reviewsInputs } from "./inputs.ts";

describe("reviewsInputs", () => {
  it("is the product of apps and countries, app by app", () => {
    expect(reviewsInputs(["1060878359", "1100568288"], ["us", "au"])).toEqual([
      { appId: "1060878359", country: "us" },
      { appId: "1060878359", country: "au" },
      { appId: "1100568288", country: "us" },
      { appId: "1100568288", country: "au" },
    ]);
  });
});
