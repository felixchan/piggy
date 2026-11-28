import type { ConnectorContext } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { RevenueCatSecret, RevenueCatSettings, revenueCat } from "./connector.ts";

const settings = RevenueCatSettings.parse({ projectId: "proj1ab2c3d4" });
const secret = RevenueCatSecret.parse({ apiKey: " sk_test0123456789abcdef " });

const answering = (body: unknown, status = 200) => {
  const asked: { url: string; headers: Headers }[] = [];
  const ctx: ConnectorContext = {
    fetch: async (url, init) => {
      asked.push({ url: String(url), headers: new Headers(init?.headers) });
      return Response.json(body, { status });
    },
    signal: new AbortController().signal,
    log: () => {},
  };
  return { ctx, asked };
};

describe("the RevenueCat check", () => {
  it("asks for the project's apps with the secret key as a bearer token", async () => {
    const { ctx, asked } = answering({
      object: "list",
      items: [{ object: "app", id: "app1a2b3c4", name: "Tidewise (App Store)", type: "app_store" }],
      next_page: null,
      url: "/v2/projects/proj1ab2c3d4/apps",
    });
    expect(await revenueCat.check({ settings, secret }, ctx)).toEqual({ ok: true });
    expect(asked.map((a) => a.url)).toEqual([
      "https://api.revenuecat.com/v2/projects/proj1ab2c3d4/apps",
    ]);
    expect(asked[0]?.headers.get("authorization")).toBe("Bearer sk_test0123456789abcdef");
  });

  it("names what RevenueCat refused", async () => {
    const { ctx } = answering(
      {
        object: "error",
        type: "authentication_error",
        message: "Invalid API key.",
        retryable: false,
        doc_url: "https://errors.rev.cat/authentication-error",
      },
      401,
    );
    expect(await revenueCat.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: { reason: "refused", message: "RevenueCat answered 401: Invalid API key." },
    });
  });

  it("says a project it can't find is missing", async () => {
    const { ctx } = answering({ object: "error", message: "Project not found." }, 404);
    expect(await revenueCat.check({ settings, secret }, ctx)).toMatchObject({
      ok: false,
      failure: { reason: "missing" },
    });
  });

  it("takes only a v2 secret key", () => {
    expect(RevenueCatSecret.safeParse({ apiKey: "appl_public123" }).success).toBe(false);
    expect(RevenueCatSecret.parse(secret)).toEqual(secret);
  });
});
