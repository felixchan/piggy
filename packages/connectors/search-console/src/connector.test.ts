import type { ConnectorContext } from "@piggy/core";
import { decodeProtectedHeader, exportPKCS8, generateKeyPair, jwtVerify } from "jose";
import { describe, expect, it } from "vitest";
import {
  ASSERTION_SECONDS,
  GRANT_TYPE,
  grantToken,
  SCOPE,
  SearchConsoleSecret,
  SearchConsoleSettings,
  searchConsole,
  TOKEN_URL,
} from "./connector.ts";

const keys = await generateKeyPair("RS256", { extractable: true });
const email = "piggy@piggy-test.iam.gserviceaccount.com";
// The shape of the file Google downloads, with a key the test made.
const keyFile = {
  type: "service_account",
  project_id: "piggy-test",
  private_key_id: "0123456789abcdef0123456789abcdef01234567",
  private_key: await exportPKCS8(keys.privateKey),
  client_email: email,
  client_id: "100000000000000000000",
  auth_uri: "https://accounts.google.com/o/oauth2/auth",
  token_uri: "https://oauth2.googleapis.com/token",
};
const secret = SearchConsoleSecret.parse({ serviceAccount: JSON.stringify(keyFile, null, 2) });
const settings = SearchConsoleSettings.parse({ siteUrl: "sc-domain:example.com" });

interface Asked {
  url: string;
  method: string;
  headers: Headers;
  body: string;
}

/** Google, by hand: the token endpoint, then the sites list. */
const google = (
  sites: unknown,
  token: { status: number; body: unknown } = {
    status: 200,
    body: { access_token: "ya29.test-token", expires_in: 3599, token_type: "Bearer" },
  },
) => {
  const asked: Asked[] = [];
  const ctx: ConnectorContext = {
    fetch: async (url, init) => {
      asked.push({
        url: String(url),
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: init?.body ? String(init.body) : "",
      });
      return String(url) === TOKEN_URL
        ? Response.json(token.body, { status: token.status })
        : Response.json(sites);
    },
    signal: new AbortController().signal,
    log: () => {},
  };
  return { ctx, asked };
};

const tidewise = { siteUrl: "sc-domain:example.com", permissionLevel: "siteRestrictedUser" };

describe("the Search Console check", () => {
  it("makes the JWT bearer grant, signed with the service account's key", async () => {
    const { ctx, asked } = google({ siteEntry: [tidewise] });
    expect(await searchConsole.check({ settings, secret }, ctx)).toEqual({ ok: true });
    const [grant, list] = asked;
    expect(grant?.url).toBe("https://oauth2.googleapis.com/token");
    expect(grant?.method).toBe("POST");
    const form = new URLSearchParams(grant?.body);
    expect(form.get("grant_type")).toBe(GRANT_TYPE);
    const assertion = form.get("assertion") ?? "";
    expect(decodeProtectedHeader(assertion)).toEqual({
      alg: "RS256",
      typ: "JWT",
      kid: keyFile.private_key_id,
    });
    // Verified with the public half of the key the test made.
    const { payload } = await jwtVerify(assertion, keys.publicKey, {
      issuer: email,
      audience: "https://oauth2.googleapis.com/token",
    });
    expect(payload.scope).toBe("https://www.googleapis.com/auth/webmasters.readonly");
    expect(payload.scope).toBe(SCOPE);
    expect((payload.exp ?? 0) - (payload.iat ?? 0)).toBe(ASSERTION_SECONDS);

    expect(list?.url).toBe("https://searchconsole.googleapis.com/webmasters/v3/sites");
    expect(list?.headers.get("authorization")).toBe("Bearer ya29.test-token");
  });

  it("says when the site is not among those listed", async () => {
    const { ctx } = google({
      siteEntry: [{ siteUrl: "https://example.com/", permissionLevel: "siteOwner" }],
    });
    expect(await searchConsole.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: {
        reason: "missing",
        message: `sc-domain:example.com is not among the service account's properties: add ${email} as a user of it in Search Console.`,
      },
    });
    // A service account that is a user of nothing gets no siteEntry at all.
    expect(await searchConsole.check({ settings, secret }, google({}).ctx)).toMatchObject({
      ok: false,
      failure: { reason: "missing" },
    });
  });

  it("says when it is listed but may not read the numbers", async () => {
    const { ctx } = google({ siteEntry: [{ ...tidewise, permissionLevel: "siteUnverifiedUser" }] });
    expect(await searchConsole.check({ settings, secret }, ctx)).toMatchObject({
      ok: false,
      failure: { reason: "forbidden" },
    });
  });

  it("names a refused grant, and asks nothing more", async () => {
    const { ctx, asked } = google(
      {},
      {
        status: 400,
        body: { error: "invalid_grant", error_description: "Invalid JWT Signature." },
      },
    );
    expect(await searchConsole.check({ settings, secret }, ctx)).toEqual({
      ok: false,
      failure: {
        reason: "refused",
        message:
          "Google refused the service account's grant, 400: invalid_grant (Invalid JWT Signature.)",
      },
    });
    expect(asked).toHaveLength(1);
  });

  it("grants the token the importer asks with too, or says why not", async () => {
    const { ctx } = google({});
    expect(await grantToken(secret, ctx)).toEqual({
      ok: true,
      token: "ya29.test-token",
      account: expect.objectContaining({ client_email: email }),
    });
    const broken = SearchConsoleSecret.parse({
      serviceAccount: JSON.stringify({ ...keyFile, private_key: "not a key" }),
    });
    expect(await grantToken(broken, ctx)).toEqual({
      ok: false,
      reason: "secret",
      message: "The service account's private key can't be read.",
    });
  });

  it("tells the owner to verify the property, then add the service account's email as a user", () => {
    const help = searchConsole.help.map((step) => step.text).join(" ");
    expect(help).toMatch(/must be verified first/);
    expect(help).toMatch(/client_email.*Users and permissions.*Add user/);
  });

  it("takes the whole JSON key, and a property as Search Console writes it", () => {
    expect(SearchConsoleSecret.safeParse({ serviceAccount: "{}" }).success).toBe(false);
    expect(SearchConsoleSecret.safeParse({ serviceAccount: "not json" }).success).toBe(false);
    expect(SearchConsoleSecret.parse(secret)).toEqual(secret);
    expect(SearchConsoleSettings.safeParse({ siteUrl: "https://example.com/" }).success).toBe(true);
    expect(SearchConsoleSettings.safeParse({ siteUrl: "example.com" }).success).toBe(false);
  });
});
