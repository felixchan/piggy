import { randomBytes } from "node:crypto";
import { type Connection, connect, schema } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { authService, createAuth } from "./auth.ts";
import { testServices, totpCode } from "./testing.ts";

const origin = "http://127.0.0.1:4480";
/** Stand-ins made for this run: never anyone's sign-in. */
const email = "owner@piggy.test";
const password = randomBytes(18).toString("base64url");

let connection: Connection;
let app: ReturnType<typeof createApp>;

/** One browser's cookies, kept across requests as a browser keeps them. */
class Browser {
  private cookies = new Map<string, string>();

  async request(method: string, path: string, body?: unknown) {
    const response = await app.request(path, {
      method,
      headers: {
        origin,
        "content-type": "application/json",
        cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const line of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = line.split(";");
      const [name = "", value = ""] = pair.split("=", 2);
      const expired = attributes.some((a) => a.trim().toLowerCase() === "max-age=0");
      if (expired || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }

  signIn = () => this.request("POST", "/api/auth/sign-in/email", { email, password });
  signOut = () => this.request("POST", "/api/auth/sign-out", {});
}

const secretOf = (totpURI: string) => new URL(totpURI).searchParams.get("secret") ?? "";

const enabled = async () =>
  (await connection.db.query.user.findFirst({ where: (user, { eq }) => eq(user.email, email) }))
    ?.twoFactorEnabled;

beforeAll(async () => {
  connection = connect(await freshDatabase("twofactor"));
  const config = { secret: randomBytes(32).toString("base64"), baseURL: origin };
  await createAuth(connection.db, config, "open").api.signUpEmail({
    body: { email, password, name: "owner" },
  });
  const auth = createAuth(connection.db, config);
  app = createApp(testServices(connection.db, { auth: authService(auth), requireTwoFactor: true }));
});

afterAll(async () => {
  await connection?.close();
});

describe("the owner's two-factor, where the box requires it", () => {
  const browser = new Browser();
  let secret = "";
  let backupCodes: string[] = [];

  it("refuses every route but the session until two-factor is on", async () => {
    expect((await browser.signIn()).status).toBe(200);
    expect(await browser.request("GET", "/api/projects")).toEqual({
      status: 403,
      body: { error: "two-factor first", reason: "Turn on two-factor first, in Settings." },
    });
    expect((await browser.request("GET", "/api/session")).body).toMatchObject({
      user: { email, twoFactorEnabled: false },
      twoFactorFirst: true,
    });
  });

  it("turns on with the password, then a code to confirm, and lets the owner in", async () => {
    expect((await browser.request("POST", "/api/auth/two-factor/enable", {})).status).toBe(400);
    const turned = await browser.request("POST", "/api/auth/two-factor/enable", { password });
    expect(turned.status).toBe(200);
    secret = secretOf(turned.body.totpURI);
    backupCodes = turned.body.backupCodes;
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(backupCodes).toHaveLength(10);
    // Not on until a code confirms it.
    expect(await enabled()).toBe(false);
    expect((await browser.request("GET", "/api/projects")).status).toBe(403);

    const wrong = String((Number(totpCode(secret)) + 1) % 1_000_000).padStart(6, "0");
    const refused = await browser.request("POST", "/api/auth/two-factor/verify-totp", {
      code: wrong,
    });
    expect(refused.status).toBe(401);
    expect(await enabled()).toBe(false);

    const confirmed = await browser.request("POST", "/api/auth/two-factor/verify-totp", {
      code: totpCode(secret),
    });
    expect(confirmed.status).toBe(200);
    expect(await enabled()).toBe(true);
    expect((await browser.request("GET", "/api/projects")).status).toBe(200);
    expect((await browser.request("GET", "/api/session")).body).toMatchObject({
      user: { twoFactorEnabled: true },
      twoFactorFirst: false,
    });
  });

  it("asks for a code at sign-in, and takes the authenticator's or a backup code once", async () => {
    await browser.signOut();
    const signedIn = await browser.signIn();
    expect(signedIn.body).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ["totp"] });
    expect((await browser.request("GET", "/api/session")).status).toBe(401);
    const verified = await browser.request("POST", "/api/auth/two-factor/verify-totp", {
      code: totpCode(secret),
    });
    expect(verified.status).toBe(200);
    expect((await browser.request("GET", "/api/projects")).status).toBe(200);

    const backup = backupCodes[0] ?? "";
    await browser.signOut();
    await browser.signIn();
    const byBackup = await browser.request("POST", "/api/auth/two-factor/verify-backup-code", {
      code: backup,
    });
    expect(byBackup.status).toBe(200);
    expect((await browser.request("GET", "/api/projects")).status).toBe(200);

    await browser.signOut();
    await browser.signIn();
    const again = await browser.request("POST", "/api/auth/two-factor/verify-backup-code", {
      code: backup,
    });
    expect(again.status).toBe(401);
    await browser.request("POST", "/api/auth/two-factor/verify-totp", { code: totpCode(secret) });
    expect((await browser.request("GET", "/api/session")).status).toBe(200);
  });

  it("turns off only with the password and a code, and the box asks for it again", async () => {
    const noCode = await browser.request("POST", "/api/auth/two-factor/disable", { password });
    expect(noCode.status).toBe(400);
    expect(noCode.body.message).toBe("Turning two-factor off takes a code.");
    const wrongCode = await browser.request("POST", "/api/auth/two-factor/disable", {
      password,
      code: "000000" === totpCode(secret) ? "111111" : "000000",
    });
    expect(wrongCode.status).toBe(401);
    expect(await enabled()).toBe(true);

    const off = await browser.request("POST", "/api/auth/two-factor/disable", {
      password,
      code: totpCode(secret),
    });
    expect(off.status).toBe(200);
    expect(await enabled()).toBe(false);
    expect(await connection.db.select().from(schema.twoFactor)).toEqual([]);
    expect((await browser.request("GET", "/api/projects")).status).toBe(403);

    await browser.signOut();
    expect((await browser.signIn()).body).not.toHaveProperty("twoFactorRedirect");
  });
});
