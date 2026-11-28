import { describe, expect, it } from "vitest";
import { monthTitle, shortDay, today } from "./format.ts";

describe("calendar days", () => {
  it("are written as the day they are, whatever the browser's zone", () => {
    expect(shortDay("2026-11-15")).toBe("Sun, Nov 15");
    expect(shortDay("2027-01-01")).toBe("Fri, Jan 1");
    expect(monthTitle("2026-11-15")).toBe("November 2026");
  });

  it("make today from the browser's own date", () => {
    expect(today(new Date(2026, 0, 5, 23, 30))).toBe("2026-01-05");
  });
});
