import { connectorKinds } from "@piggy/connectors";
import { describe, expect, it } from "vitest";
import { getImporter, importers } from "./index.ts";

describe("the importers", () => {
  it("are each a connector's, one per source, each found by it", () => {
    const sources = importers.map((i) => i.source);
    expect(new Set(sources).size).toBe(sources.length);
    for (const importer of importers) {
      expect(connectorKinds).toContain(importer.source);
      expect(getImporter(importer.source)).toBe(importer);
    }
    expect(getImporter("nope")).toBeUndefined();
  });

  it("each declare something to write", () => {
    for (const importer of importers) {
      expect(importer.metrics.length + importer.events.length, importer.source).toBeGreaterThan(0);
    }
  });

  it("hold App Store Connect's", () => {
    expect(getImporter("app-store-connect")?.title).toBe("App Store Connect");
  });

  it("hold Search Console's", () => {
    expect(getImporter("search-console")?.title).toBe("Search Console");
  });
});
