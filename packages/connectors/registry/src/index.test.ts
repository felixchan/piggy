import { formFields } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { connectorKinds, connectors, getConnector } from "./index.ts";

describe("the connectors", () => {
  it("are App Store Connect, RevenueCat, Search Console, Mercury, Gmail and Amazon SES, each found by its kind", () => {
    expect(connectorKinds).toEqual([
      "app-store-connect",
      "revenuecat",
      "search-console",
      "mercury",
      "gmail",
      "ses",
    ]);
    for (const connector of connectors) expect(getConnector(connector.kind)).toBe(connector);
    expect(getConnector("nope")).toBeUndefined();
  });

  it("each give a form for their settings and their secret", () => {
    for (const connector of connectors) {
      expect(formFields(connector.settings).length, connector.kind).toBeGreaterThan(0);
      expect(formFields(connector.secret).length, connector.kind).toBeGreaterThan(0);
    }
  });

  it("each say how to get the key, with the page to visit first", () => {
    for (const connector of connectors) {
      expect(connector.help[0]?.url, connector.kind).toMatch(/^https:\/\//);
    }
  });
});
