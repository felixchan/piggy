import { describe, expect, it } from "vitest";
import {
  goesLine,
  messageLabel,
  rampLine,
  rampOf,
  rampText,
  shortHash,
  windowLine,
} from "./outreach.ts";

describe("outreach's words", () => {
  it("say when a message goes in the recipient's time", () => {
    expect(goesLine("2026-11-02T15:00:00.000Z", "America/Chicago")).toBe(
      "Mon 2 Nov, 9:00 in America/Chicago",
    );
    expect(goesLine("2026-10-04T22:00:00.000Z", "Australia/Sydney")).toBe(
      "Mon 5 Oct, 9:00 in Australia/Sydney",
    );
  });

  it("say the window, the ramp and what a message is", () => {
    expect(windowLine({ days: ["mon", "tue", "wed", "thu", "fri"], from: 9, until: 17 })).toBe(
      "9:00–17:00, Mon–Fri",
    );
    expect(windowLine({ days: ["sat", "mon"], from: 10, until: 12 })).toBe("10:00–12:00, Mon, Sat");
    const ramp = [
      { fromDay: 0, cap: 5 },
      { fromDay: 7, cap: 10 },
    ];
    expect(rampLine(ramp)).toBe("5 from day 0, 10 from day 7");
    expect(rampOf(rampText(ramp))).toEqual(ramp);
    expect(messageLabel("out", "follow_up")).toBe("Follow-up");
    expect(messageLabel("in", null)).toBe("Their reply");
    expect(shortHash("a".repeat(64))).toBe("aaaaaaaaaaaa");
  });
});
