import { importScheduleIn } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { importDetail, scheduleLine, windowLabel } from "./imports.ts";

/** Intl sets a range's dash between thin spaces. */
const to = "\u2009–\u2009";

describe("an import's row", () => {
  it("names its days, both included, and the rows it wrote", () => {
    expect(windowLabel("2026-10-22", "2026-10-28")).toBe(`Oct 22${to}28, 2026`);
    expect(windowLabel("2026-09-29", "2026-10-05")).toBe(`Sep 29${to}Oct 5, 2026`);
    expect(
      importDetail({ windowFrom: "2026-10-28", windowUntil: "2026-10-28", rowsWritten: 1 }),
    ).toBe("Oct 28, 2026 · 1 row");
  });

  it("says when it imports by itself, or why not", () => {
    const schedule = importScheduleIn("America/Chicago");
    expect(scheduleLine({ scheduled: true, schedule })).toBe("Each day at 6:30 in America/Chicago");
    expect(scheduleLine({ scheduled: "Connect RevenueCat first.", schedule: null })).toBe(
      "Connect RevenueCat first.",
    );
  });
});
