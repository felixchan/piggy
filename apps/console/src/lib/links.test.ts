import { describe, expect, it } from "vitest";
import { windowOf } from "./links.ts";

describe("the Links page's range", () => {
  it("is the last complete days, ending yesterday in UTC", () => {
    const now = new Date("2026-10-30T03:00:00Z");
    expect(windowOf("7", now)).toEqual({ from: "2026-10-23", until: "2026-10-29" });
    expect(windowOf("28", now)).toEqual({ from: "2026-10-02", until: "2026-10-29" });
    expect(windowOf("90", now)).toEqual({ from: "2026-08-01", until: "2026-10-29" });
  });
});
