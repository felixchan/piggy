import { generateKeyPairSync, randomBytes } from "node:crypto";
import type { ConnectorContext } from "@piggy/core";
import { type Connection, connect, connections, projects } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { keyringOf } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ConnectionStore, connectionStore, NotConnected } from "./store.ts";
import { wakes } from "./wakes.ts";

let connection: Connection;
let store: ConnectionStore;
let tidewise: { id: string };
const keyring = keyringOf(randomBytes(32).toString("base64"));
const apiKey = "sk_store0123456789abcdef";

beforeAll(async () => {
  connection = connect(await freshDatabase("connections"));
  store = connectionStore({ db: connection.db, keyring });
  tidewise = await projects.create(connection.db, {
    slug: "tidewise",
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  });
});
afterAll(() => connection?.close());

const answering = (respond: () => Promise<Response>) => {
  const logged: unknown[] = [];
  const ctx: ConnectorContext = {
    fetch: respond,
    signal: new AbortController().signal,
    log: (message, data) => logged.push({ message, ...data }),
  };
  return { ctx, logged };
};

describe("a project's connections", () => {
  it("list every connector, none saved yet", async () => {
    const listed = await store.list(tidewise.id);
    expect(listed.map((c) => [c.kind, c.saved, c.status, c.hasSecret])).toEqual([
      ["app-store-connect", false, "unchecked", false],
      ["revenuecat", false, "unchecked", false],
      ["search-console", false, "unchecked", false],
      ["mercury", false, "unchecked", false],
      ["gmail", false, "unchecked", false],
      ["ses", false, "unchecked", false],
    ]);
    expect(listed[1]?.form.secret).toMatchObject([
      { name: "apiKey", multiline: false, optional: false },
      { name: "webhookSigningSecret", optional: true },
    ]);
    expect(listed.map((c) => c.webhook?.made ?? null)).toEqual([
      null,
      false,
      null,
      null,
      null,
      null,
    ]);
  });

  it("are not connected until a secret is saved", async () => {
    await expect(store.openConnection(tidewise.id, "revenuecat")).rejects.toMatchObject({
      name: "NotConnected",
      why: "none",
    });
    await store.save(tidewise.id, "revenuecat", { settings: { projectId: "proj1" } });
    await expect(store.openConnection(tidewise.id, "revenuecat")).rejects.toBeInstanceOf(
      NotConnected,
    );
    await expect(store.openConnection(tidewise.id, "revenuecat")).rejects.toMatchObject({
      why: "no-secret",
    });
  });

  it("give their settings alone, typed, without opening the secret", async () => {
    expect(await store.settingsOf(tidewise.id, "search-console")).toBeUndefined();
    await store.save(tidewise.id, "search-console", {
      settings: { siteUrl: "sc-domain:tidewise.example" },
    });
    const settings = await store.settingsOf(tidewise.id, "search-console");
    expect(settings?.siteUrl).toBe("sc-domain:tidewise.example");
    await store.remove(tidewise.id, "search-console");
    expect(await store.settingsOf(tidewise.id, "search-console")).toBeUndefined();
  });

  it("open to the settings and the secret, typed, the secret sealed at rest", async () => {
    const saved = await store.save(tidewise.id, "revenuecat", {
      settings: { projectId: "proj1" },
      secret: { apiKey },
    });
    expect(saved).toMatchObject({ saved: true, hasSecret: true, status: "unchecked" });
    expect(JSON.stringify(saved)).not.toContain(apiKey);
    const stored = await connections.sealedOf(connection.db, tidewise.id, "revenuecat");
    expect(stored?.secret?.ciphertext).not.toContain(apiKey);

    const opened = await store.openConnection(tidewise.id, "revenuecat");
    expect(opened.secret.apiKey).toBe(apiKey);
    expect(opened.settings.projectId).toBe("proj1");
  });

  it("keep the stored secret when saved without one", async () => {
    await store.save(tidewise.id, "revenuecat", { settings: { projectId: "proj2" } });
    const opened = await store.openConnection(tidewise.id, "revenuecat");
    expect(opened).toEqual({ settings: { projectId: "proj2" }, secret: { apiKey } });
  });

  it("keep what a check found: ok, or failing with the error", async () => {
    const ok = answering(async () => Response.json({ items: [] }));
    expect(await store.check(tidewise.id, "revenuecat", ok.ctx)).toMatchObject({
      status: "ok",
      lastError: null,
    });

    const refused = answering(async () =>
      Response.json({ message: "Invalid API key." }, { status: 401 }),
    );
    const failing = await store.check(tidewise.id, "revenuecat", refused.ctx);
    expect(failing).toMatchObject({
      status: "failing",
      lastError: "The service refused the key. RevenueCat answered 401: Invalid API key.",
    });
    expect(failing.lastCheckedAt).toBeInstanceOf(Date);
    expect(await store.failing()).toMatchObject([
      { kind: "revenuecat", title: "RevenueCat", project: { slug: "tidewise" } },
    ]);
  });

  it("record a network error as unavailable, with no secret in it or in the log", async () => {
    const down = answering(async () => {
      throw new Error(`connect ECONNREFUSED, sent Authorization: Bearer ${apiKey}`);
    });
    const failing = await store.check(tidewise.id, "revenuecat", down.ctx);
    expect(failing.lastError).toMatch(/^The service is unavailable\. Error: connect ECONNREFUSED/);
    expect(failing.lastError).not.toContain(apiKey);
    expect(JSON.stringify(down.logged)).not.toContain(apiKey);
  });

  it("say a secret sealed under another key can't be opened", async () => {
    const elsewhere = connectionStore({
      db: connection.db,
      keyring: keyringOf(randomBytes(32).toString("base64")),
    });
    const result = await elsewhere.check(
      tidewise.id,
      "revenuecat",
      answering(async () => Response.json({})).ctx,
    );
    expect(result).toMatchObject({
      status: "failing",
      lastError: expect.stringMatching(/can't be opened/),
    });
  });

  it("make the webhook's secret once, keep it through a new key, and take only a delivery carrying it", async () => {
    const delivery = (authorization?: string) => ({
      body: "{}",
      headers: new Headers(authorization ? { authorization } : {}),
    });
    // Before its own secret is made, nothing is the service's.
    expect(await store.authorizeDelivery(tidewise.id, "revenuecat", delivery("anything"))).toBe(
      false,
    );
    await expect(store.makeWebhookSecret(tidewise.id, "search-console")).rejects.toThrow(
      /takes no webhook/,
    );

    const made = await store.makeWebhookSecret(tidewise.id, "revenuecat");
    expect(made.authorization).toMatch(/^[\w-]{43}$/);
    expect(made.connection.webhook).toMatchObject({ made: true });
    expect(JSON.stringify(made.connection)).not.toContain(made.authorization);
    const stored = await connections.sealedOf(connection.db, tidewise.id, "revenuecat");
    expect(stored?.webhookSecret?.ciphertext).not.toContain(made.authorization);

    // A new key leaves it; it is the header, exactly.
    await store.save(tidewise.id, "revenuecat", {
      settings: { projectId: "proj2" },
      secret: { apiKey },
    });
    expect((await store.list(tidewise.id))[1]?.webhook).toMatchObject({ made: true });
    expect(
      await store.authorizeDelivery(tidewise.id, "revenuecat", delivery(made.authorization)),
    ).toBe(true);
    for (const wrong of [undefined, `Bearer ${made.authorization}`, made.authorization.slice(1)]) {
      expect(await store.authorizeDelivery(tidewise.id, "revenuecat", delivery(wrong))).toBe(false);
    }

    // Made again, the old one is refused.
    const again = await store.makeWebhookSecret(tidewise.id, "revenuecat");
    expect(
      await store.authorizeDelivery(tidewise.id, "revenuecat", delivery(made.authorization)),
    ).toBe(false);
    expect(
      await store.authorizeDelivery(tidewise.id, "revenuecat", delivery(again.authorization)),
    ).toBe(true);

    // Under another key it won't open, so nothing is the service's.
    const elsewhere = connectionStore({
      db: connection.db,
      keyring: keyringOf(randomBytes(32).toString("base64")),
    });
    expect(
      await elsewhere.authorizeDelivery(tidewise.id, "revenuecat", delivery(again.authorization)),
    ).toBe(false);
  });

  it("wake their project's waiting work when a check turns them ok, once: App Store Connect's offers", async () => {
    const woken: [string, string][] = [];
    const waking = connectionStore({
      db: connection.db,
      keyring,
      queue: { wake: async (work, projectId) => void woken.push([work, projectId]) },
    });
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    await waking.save(tidewise.id, "app-store-connect", {
      settings: { issuerId: "57246542-96fe-1a63-e053-0824d011072a", keyId: "2X9R4HXF34" },
      secret: { privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString() },
    });
    const apple = (status: number) =>
      answering(async () =>
        Response.json(status === 200 ? { data: [{ id: "1", type: "apps" }] } : {}, { status }),
      );

    expect((await waking.check(tidewise.id, "app-store-connect", apple(401).ctx)).status).toBe(
      "failing",
    );
    expect(woken).toEqual([]);
    expect((await waking.check(tidewise.id, "app-store-connect", apple(200).ctx)).status).toBe(
      "ok",
    );
    expect(woken).toEqual([["codesMake", tidewise.id]]);
    // Already ok: checked again, nothing more is woken.
    await waking.check(tidewise.id, "app-store-connect", apple(200).ctx);
    expect(woken).toEqual([["codesMake", tidewise.id]]);
    expect(wakes).toEqual({
      "app-store-connect": ["codesMake"],
      mercury: ["payeesSync", "payoutsSend"],
      gmail: ["outreachRead"],
      ses: ["emailsSend"],
    });
  });

  it("can be removed, the secret with it", async () => {
    expect((await store.remove(tidewise.id, "revenuecat"))?.saved).toBe(false);
    expect(await store.remove(tidewise.id, "revenuecat")).toBeUndefined();
    await expect(store.openConnection(tidewise.id, "revenuecat")).rejects.toMatchObject({
      why: "none",
    });
  });
});
