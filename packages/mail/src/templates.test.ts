import { systemTheme } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { money, monthOf, render } from "./templates.ts";

describe("the app's email", () => {
  it("sends the sign-in link in plain text first, and the same in the theme's HTML", () => {
    const link = "https://creators.example.com/auth/magic-link/verify?token=abc&callbackURL=/";
    const mail = render("sign_in", { app: "Tidewise", link, minutes: 15 }, systemTheme);
    expect(mail.subject).toBe("Your link to sign in to Tidewise");
    expect(mail.textBody).toContain(`Sign in: ${link}`);
    expect(mail.textBody).not.toContain("Piggy");
    expect(mail.htmlBody).toContain(
      'href="https://creators.example.com/auth/magic-link/verify?token=abc&#38;callbackURL=/"',
    );
    expect(mail.htmlBody).toContain("background:Canvas");
  });

  it("says a statement's money plainly, and a failed payout's reason", () => {
    const statement = render(
      "statement",
      {
        app: "Tidewise",
        name: "Maya",
        period: "2026-10",
        currency: "USD",
        amountCents: 4420,
        paymentsCents: 4760,
        refundsCents: -340,
        lines: 15,
        statementUrl: null,
      },
      systemTheme,
    );
    expect(statement.subject).toBe("Your Tidewise statement for October 2026");
    expect(statement.textBody).toContain("Paid: $44.20");
    expect(statement.textBody).toContain("Less refunds: −$3.40");
    const failed = render(
      "payout_failed",
      {
        app: "Tidewise",
        name: "Maya",
        period: "2026-10",
        currency: "USD",
        amountCents: 4420,
        reason: "The bank returned it",
        homeUrl: "https://creators.example.com/",
      },
      systemTheme,
    );
    expect(failed.textBody).toContain("didn't go through. The bank returned it.");
    expect(failed.textBody).toContain("Your page: https://creators.example.com/");
  });

  it("escapes what it is given in the HTML", () => {
    const mail = render(
      "invitation",
      { app: "Tidewise", name: "<Maya & co>", link: "https://creators.example.com/i/x" },
      systemTheme,
    );
    expect(mail.htmlBody).toContain("&#60;Maya &#38; co&#62;");
    expect(mail.textBody).toContain("<Maya & co>");
  });

  it("writes money and months as a person reads them", () => {
    expect(money(123456, "USD")).toBe("$1,234.56");
    expect(money(-340, "USD")).toBe("−$3.40");
    expect(money(123456, "EUR")).toBe("€1,234.56");
    expect(monthOf("2026-01")).toBe("January 2026");
  });
});
