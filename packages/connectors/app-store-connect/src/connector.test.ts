import type { ConnectorContext } from "@piggy/core";
import { decodeProtectedHeader, exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import {
  AppStoreConnectSecret,
  AppStoreConnectSettings,
  AUDIENCE,
  appStoreConnect,
  TOKEN_SECONDS,
} from "./connector.ts";

const keys = await generateKeyPair("ES256", { extractable: true });
const secret = AppStoreConnectSecret.parse({ privateKey: await exportPKCS8(keys.privateKey) });
const settings = AppStoreConnectSettings.parse({
  issuerId: "57246542-96fe-1a63-e053-0824d011072a",
  keyId: "2X9R4HXF34",
});

/** A context whose fetch answers once, as written, and keeps what it was asked. */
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

const tokenOf = (headers: Headers | undefined) =>
  headers?.get("authorization")?.replace(/^Bearer /, "") ?? "";

describe("the App Store Connect check", () => {
  it("signs an ES256 token with the key's id, for Apple's audience, for twenty minutes", async () => {
    const { ctx, asked } = answering({ data: [{ id: "1", type: "apps" }] });
    expect(await appStoreConnect.check({ settings, secret }, ctx)).toEqual({ ok: true });
    expect(asked.map((a) => a.url)).toEqual([
      "https://api.appstoreconnect.apple.com/v1/apps?limit=1",
    ]);
    const token = tokenOf(asked[0]?.headers);
    expect(decodeProtectedHeader(token)).toEqual({ alg: "ES256", kid: "2X9R4HXF34", typ: "JWT" });
    // Verified with the public half of the key the test made.
    const { payload } = await jwtVerify(token, keys.publicKey, {
      issuer: settings.issuerId,
      audience: AUDIENCE,
    });
    expect(payload.aud).toBe("appstoreconnect-v1");
    expect(payload.iss).toBe("57246542-96fe-1a63-e053-0824d011072a");
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(TOKEN_SECONDS);
    expect(TOKEN_SECONDS).toBe(1200);
  });

  it("names what Apple refused", async () => {
    const { ctx } = answering(
      {
        errors: [
          {
            status: "401",
            code: "NOT_AUTHORIZED",
            title: "Authentication credentials are missing or invalid.",
            detail: "Provide a properly configured and signed bearer token.",
          },
        ],
      },
      401,
    );
    expect(await appStoreConnect.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: {
        reason: "refused",
        message:
          "App Store Connect answered 401: Authentication credentials are missing or invalid. Provide a properly configured and signed bearer token.",
      },
    });
  });

  it("says a key it can't read is the key's fault, without asking Apple", async () => {
    const { ctx, asked } = answering({});
    const broken = {
      privateKey: "-----BEGIN PRIVATE KEY-----\nnot a key\n-----END PRIVATE KEY-----",
    };
    const result = await appStoreConnect.check({ settings, secret: broken }, ctx);
    expect(result).toMatchObject({ ok: false, failure: { reason: "secret" } });
    expect(asked).toHaveLength(0);
  });

  it("checks the settings and the key's shape before anything is saved", () => {
    const bad = AppStoreConnectSettings.safeParse({
      issuerId: "x",
      keyId: "abc",
      appId: "uv",
      providerToken: "pt=118000000",
    });
    expect(bad.error?.issues.map((i) => i.path[0])).toEqual([
      "issuerId",
      "keyId",
      "appId",
      "providerToken",
    ]);
    expect(AppStoreConnectSecret.safeParse({ privateKey: "sk_123" }).success).toBe(false);
    // What is stored parses again.
    expect(AppStoreConnectSecret.parse(secret)).toEqual(secret);
  });
});
