import type { ConnectorContext } from "@piggy/core";
import { replayFetch } from "@piggy/fetch";
import { describe, expect, it } from "vitest";
import { MercurySecret, MercurySettings, mercury } from "./connector.ts";
import { MERCURY_RECORDED, mercuryRecordings, RECORDED_ACCOUNT } from "./recordings.ts";

const secret = MercurySecret.parse({ token: " secret-token:mercury_sandbox_abc123 " });

const context = (fetch: typeof globalThis.fetch): ConnectorContext => ({
  fetch,
  signal: new AbortController().signal,
  log: () => {},
});

const asking = async () => {
  const replies = replayFetch(await mercuryRecordings());
  const asked: { url: string; authorization: string | null }[] = [];
  const fetch = (async (input, init) => {
    asked.push({
      url: String(input),
      authorization: new Headers(init?.headers).get("authorization"),
    });
    return replies(input, init);
  }) as typeof globalThis.fetch;
  return { ctx: context(fetch), asked };
};

describe("the Mercury connection", () => {
  it("is the sandbox until it says otherwise, and takes the store names as one line", () => {
    const settings = MercurySettings.parse({ accountId: RECORDED_ACCOUNT });
    expect(settings).toEqual({
      environment: "sandbox",
      accountId: RECORDED_ACCOUNT,
      storeNames: ["Apple", "Google"],
    });
    expect(MercurySettings.parse({ ...settings, storeNames: " Apple Inc. , Google " })).toEqual({
      ...settings,
      storeNames: ["Apple Inc.", "Google"],
    });
    // What is stored is parsed again when it is read.
    expect(MercurySettings.parse(settings)).toEqual(settings);
    expect(MercurySettings.safeParse({ ...settings, environment: "live" }).success).toBe(false);
  });

  it("takes only Mercury's token, the whole of it", () => {
    expect(secret.token).toBe("secret-token:mercury_sandbox_abc123");
    expect(MercurySecret.safeParse({ token: "mercury_sandbox_abc123" }).success).toBe(false);
  });
});

describe("the Mercury check", () => {
  it("asks the sandbox for the token's accounts, the token as a bearer, and finds the account", async () => {
    const { ctx, asked } = await asking();
    const settings = MercurySettings.parse({ accountId: RECORDED_ACCOUNT });
    expect(await mercury.check({ settings, secret }, ctx)).toEqual({ ok: true });
    expect(asked).toEqual([
      {
        url: "https://api-sandbox.mercury.com/api/v1/accounts",
        authorization: "Bearer secret-token:mercury_sandbox_abc123",
      },
    ]);
  });

  it("asks production when told to", async () => {
    const urls: string[] = [];
    const fetch = (async (input) => {
      urls.push(String(input));
      return Response.json({ accounts: [{ id: "a-1" }] });
    }) as typeof globalThis.fetch;
    const settings = MercurySettings.parse({ environment: "production", accountId: "a-1" });
    expect(await mercury.check({ settings, secret }, context(fetch))).toEqual({ ok: true });
    expect(urls).toEqual(["https://api.mercury.com/api/v1/accounts"]);
  });

  it("says when the token can't see the account", async () => {
    const { ctx } = await asking();
    const settings = MercurySettings.parse({ accountId: "someone-else" });
    expect(await mercury.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: {
        reason: "missing",
        message: "The token can't see the account someone-else: it sees 1 other.",
      },
    });
  });

  it("names what Mercury refused", async () => {
    const fetch = (async () =>
      Response.json(
        { errors: { message: "Invalid token." } },
        { status: 401 },
      )) as typeof globalThis.fetch;
    const settings = MercurySettings.parse({ accountId: RECORDED_ACCOUNT });
    expect(await mercury.check({ settings, secret }, context(fetch))).toEqual({
      ok: false,
      failure: { reason: "refused", message: "Mercury answered 401: Invalid token." },
    });
  });

  it("carries its recordings, which say what they are", () => {
    expect(mercury.recordings).toBe(mercuryRecordings);
    expect(MERCURY_RECORDED).toBe("shaped from Mercury's documentation, not yet recorded");
  });
});
