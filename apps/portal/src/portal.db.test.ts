import { randomBytes } from "node:crypto";
import { createAuth } from "@piggy/api/auth";
import { invitationOwner } from "@piggy/creators";
import {
  type Connection,
  codes,
  connect,
  creators,
  emails,
  type ProjectWork,
  payouts,
  portal,
  projects,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { keyringOf, signReference } from "@piggy/secrets";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPortal } from "./app.ts";
import { portalFiles } from "./files.ts";
import { portalServices } from "./services.ts";

const GO = "localhost:5541";
const CREATORS = "127.0.0.1:5541";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.5.0";
const ANDROID =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const SECRET = randomBytes(32).toString("base64");
const KEY = randomBytes(32).toString("base64");
const keyring = keyringOf(KEY);

let connection: Connection;
let tidewiseId: string;
/** What the portal asked of the worker, in order. */
const woken: [ProjectWork, string][] = [];

const portalWith = (allowDraftAgreement: boolean) =>
  createPortal(
    portalServices({
      db: connection.db,
      wake: async (work, projectId) => {
        woken.push([work, projectId]);
      },
      keyring,
      secret: SECRET,
      files: portalFiles(),
      allowDraftAgreement,
      zone: "America/Chicago",
      log: () => {},
    }),
  );
let app: ReturnType<typeof createPortal>;

/** A request to the portal at a host, as a browser on a phone or a computer would send it. */
const at = (
  host: string,
  path: string,
  {
    ua = IPHONE,
    cookie,
    form,
    address = "203.0.113.7",
    on = app,
  }: {
    ua?: string;
    cookie?: string;
    form?: Record<string, string>;
    address?: string;
    on?: ReturnType<typeof createPortal>;
  } = {},
) =>
  Promise.resolve(
    on.request(`http://${host}${path}`, {
      method: form ? "POST" : "GET",
      headers: {
        host,
        "user-agent": ua,
        "x-forwarded-for": address,
        ...(cookie ? { cookie } : {}),
        ...(form
          ? { "content-type": "application/x-www-form-urlencoded", origin: `http://${host}` }
          : {}),
      },
      body: form ? new URLSearchParams(form).toString() : undefined,
      redirect: "manual",
    }),
  ).then(readable);

/** A page with its apostrophes and quotes as they read, the JSX's escaping undone for the test. */
const readable = async (response: Response) =>
  new Response((await response.text()).replace(/&#39;/g, "'").replace(/&quot;/g, '"'), {
    status: response.status,
    headers: response.headers,
  });

/** The cookies a response set, as a browser would send them back. */
const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

/**
 * A creator with a deal approved and their code waiting, as a deal's
 * approval leaves them; their word already chosen unless null.
 */
const dealt = async (name: string, word: string | null, email: string | null) => {
  const { db } = connection;
  const handle = name.toLowerCase();
  const creator = await creators.create(db, {
    projectId: tidewiseId,
    name,
    email,
    country: "us",
    emailSourceUrl: null,
    foundBy: null,
    channels: [{ platform: "tiktok", handle, url: `https://tiktok.com/@${handle}` }],
  });
  return db.transaction(async (tx) => {
    const deal = await creators.recordDeal(tx, {
      creatorId: creator.id,
      proposalId: null,
      shareBps: 5000,
      windowMonths: 12,
      freePeriod: "ONE_MONTH",
      feeCents: null,
    });
    if (word !== null) await creators.chooseWord(tx, creator.id, word);
    await creators.move(tx, creator.id, "candidate", "active");
    const code = await codes.queue(tx, { dealId: deal.id, projectId: tidewiseId });
    return { creatorId: creator.id, dealId: deal.id, codeId: code.id };
  });
};

/** The program's offer and a creator's code made active, as the worker leaves them. */
const live = async (codeId: string) => {
  await codes.beginOffer(connection.db, {
    projectId: tidewiseId,
    product: "6740000001",
    freePeriod: "ONE_MONTH",
    referenceName: "partners",
  });
  await codes.advanceOffer(connection.db, tidewiseId, ["making"], {
    status: "active",
    appleOfferId: "oc-1",
  });
  await codes.advance(connection.db, codeId, ["waiting"], {
    status: "active",
    appleCodeId: "occ-1",
  });
};

beforeAll(async () => {
  connection = connect(await freshDatabase("portal"));
  const tidewise = await projects.create(connection.db, {
    slug: "tidewise",
    name: "Tidewise",
    hue: "sky",
    context: {
      countries: ["us", "au", "nz"],
      competitors: [],
      terms: [],
      appStoreId: "6450000000",
    },
  });
  tidewiseId = tidewise.id;
  await creators.updateProgram(connection.db, tidewiseId, tidewise.context.countries, {
    goHost: GO,
    creatorsHost: CREATORS,
    androidPackage: "com.example.tidewise",
    androidOfferTag: "partners",
    agreementVersion: "v0",
  });
  app = portalWith(true);
});
afterAll(() => connection?.close());

describe("the portal's hosts", () => {
  it("answers a host no program names with a plain 404", async () => {
    const response = await at("elsewhere.test", "/maya");
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Not found");
  });

  it("draws every page in the app's name and theme, never Piggy's", async () => {
    const page = await (await at(GO, "/terms")).text();
    expect(page).toContain("<title>The offer's terms · Tidewise</title>");
    expect(page).toContain("This is a draft for a lawyer's review");
    expect(page).not.toMatch(/piggy/i);
    expect((await at(GO, "/portal.css")).headers.get("content-type")).toContain("text/css");
  });
});

describe("the code page", () => {
  let maya: Awaited<ReturnType<typeof dealt>>;

  beforeAll(async () => {
    maya = await dealt("Maya", "MAYA", "maya@example.com");
  });

  it("says plainly when no code is live, with no button", async () => {
    const page = await (await at(GO, "/maya")).text();
    expect(page).toContain("This offer isn't open yet.");
    expect(page).not.toContain("Redeem in the App Store");
    expect(page).toContain("MAYA");
    expect(page).toContain("An Apple Account is required.");
  });

  it("sends an iPhone to Apple's redeem screen with the word, in plain text too, with Apple's terms", async () => {
    await live(maya.codeId);
    const response = await at(GO, "/MAYA");
    const page = await response.text();
    expect(page).toContain("1 month of Tidewise, free");
    expect(page).toContain(
      'href="https://apps.apple.com/redeem?ctx=offercodes&amp;id=6450000000&amp;code=MAYA"',
    );
    expect(page).toContain(">MAYA<");
    for (const line of [
      "While supplies last.",
      "Available in the United States, Australia and New Zealand.",
      "An Apple Account is required.",
      "Codes are not for resale and have no cash value.",
      "Offer provided by Example Co.",
    ]) {
      expect(page).toContain(line);
    }
    expect(page).toContain('href="/terms"');
    // Nothing is given out but the word, and nothing counts a device.
    expect(page).not.toContain("/maya/code");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect((await at(GO, "/maya/code", { form: {} })).status).toBe(404);
  });

  it("says the offer has ended once the code is switched off", async () => {
    const ended = await dealt("Nell", "NELL", null);
    await live(ended.codeId);
    await codes.advance(connection.db, ended.codeId, ["active"], { status: "ended" });
    const page = await (await at(GO, "/nell")).text();
    expect(page).toContain("This offer has ended.");
    expect(page).not.toContain("Redeem in the App Store");
  });

  it("sends an Android phone to Google Play with the creator in the referrer", async () => {
    const page = await (await at(GO, "/maya", { ua: ANDROID })).text();
    expect(page).toContain(
      "https://play.google.com/store/apps/details?id=com.example.tidewise&amp;referrer=creator%3DMAYA",
    );
    expect(page).not.toContain("apps.apple.com");
  });

  it("shows a computer a QR code of the page itself, and the word", async () => {
    const page = await (await at(GO, "/maya", { ua: DESKTOP })).text();
    expect(page).toContain('class="qr"');
    expect(page).toContain("A QR code of this page");
    expect(page).toContain(">MAYA<");
  });

  it("answers a word no creator has with the not-found page", async () => {
    expect((await at(GO, "/nobody")).status).toBe(404);
  });
});

describe("the word check", () => {
  it("answers live with the offer's tag while the code is active, and nothing else about the creator", async () => {
    const response = await at(GO, "/api/word/maya", { ua: ANDROID });
    expect(await response.json()).toEqual({ live: true, offerTag: "partners" });
  });

  it("answers not live for a word whose code isn't made, an ended one, and no word at all", async () => {
    await dealt("Ava", "AVA", "ava@example.com");
    expect(await (await at(GO, "/api/word/nell")).json()).toEqual({ live: false });
    expect(await (await at(GO, "/api/word/AVA")).json()).toEqual({ live: false });
    expect(await (await at(GO, "/api/word/nobody")).json()).toEqual({ live: false });
  });
});

describe("the creators' host", () => {
  let luna: Awaited<ReturnType<typeof dealt>>;
  let invitation: string;
  let session: string;

  beforeAll(async () => {
    luna = await dealt("Luna", null, "luna@example.com");
    invitation = signReference(keyring, invitationOwner(tidewiseId), luna.dealId);
  });

  it("opens sign-in from an invitation's link, the address shown in part", async () => {
    const page = await (await at(CREATORS, `/i/${invitation}`)).text();
    expect(page).toContain("Welcome, Luna");
    expect(page).toContain("l•••@example.com");
    expect(page).not.toContain("luna@example.com");
    const forged = signReference(keyring, invitationOwner("another"), luna.dealId);
    expect((await at(CREATORS, `/i/${forged}`)).status).toBe(404);
  });

  it("emails a link in the app's name, and signs in by it", async () => {
    woken.length = 0;
    const asked = await at(CREATORS, "/sign-in", { form: { invitation } });
    expect(await asked.text()).toContain("Check your email");
    const [mail] = await emails
      .ofCreator(connection.db, luna.creatorId)
      .then(async (mine) =>
        mine.length > 0
          ? mine
          : (await emails.due(connection.db, tidewiseId)).filter(
              (m) => m.to === "luna@example.com",
            ),
      );
    expect(mail).toMatchObject({ kind: "sign_in", to: "luna@example.com", status: "queued" });
    expect(mail?.subject).toBe("Your link to sign in to Tidewise");
    expect(woken).toEqual([["emailsSend", tidewiseId]]);
    const link = /Sign in: (\S+)/.exec(mail?.textBody ?? "")?.[1] ?? "";
    expect(link).toMatch(/^http:\/\/127\.0\.0\.1:5541\/auth\/magic-link\/verify\?token=/);
    const verified = await at(CREATORS, link.replace(/^http:\/\/[^/]+/, ""));
    expect(verified.status).toBe(302);
    session = cookiesOf(verified);
    expect(session).toMatch(/^creators\.session_token=/);
    // Signed in, not yet signed: the agreement comes first.
    const home = await at(CREATORS, "/", { cookie: session });
    expect(home.headers.get("location")).toBe("/agreement");
  });

  it("sends no link to an address with no deal here, and says the same words", async () => {
    const page = await (
      await at(CREATORS, "/sign-in", { form: { email: "stranger@example.com" } })
    ).text();
    expect(page).toContain("Check your email");
    expect(
      (await emails.due(connection.db, tidewiseId)).filter((m) => m.to === "stranger@example.com"),
    ).toEqual([]);
  });

  it("refuses an owner's session: it opens nothing here", async () => {
    const owner = createAuth(
      connection.db,
      { secret: SECRET, baseURL: `http://${CREATORS}` },
      "open",
    );
    await owner.api.signUpEmail({
      body: { email: "luna@example.com", password: "a-long-test-password", name: "Owner" },
    });
    const signedIn = await owner.api.signInEmail({
      body: { email: "luna@example.com", password: "a-long-test-password" },
      asResponse: true,
    });
    const ownerCookie = cookiesOf(signedIn);
    expect(ownerCookie).toMatch(/better-auth\.session_token=/);
    const home = await at(CREATORS, "/", { cookie: ownerCookie });
    expect(home.headers.get("location")).toBe("/sign-in");
  });

  it("refuses to sign a draft where the setting doesn't allow it", async () => {
    const boxed = portalWith(false);
    const page = await (await at(CREATORS, "/agreement", { cookie: session, on: boxed })).text();
    expect(page).toContain("This is a draft for a lawyer's review. It can't be signed yet.");
    expect(page).not.toContain("Sign the agreement");
    const tried = await at(CREATORS, "/agreement", {
      cookie: session,
      on: boxed,
      form: { agree: "yes", name: "Luna Park" },
    });
    expect(tried.status).toBe(403);
    expect(await portal.acceptance(connection.db, luna.dealId)).toBeUndefined();
  });

  it("signs with the box ticked and a name typed: kept, Mercury's invite asked unemailed, the offer woken", async () => {
    const page = await (await at(CREATORS, "/agreement", { cookie: session })).text();
    expect(page).toContain("Tidewise pays you 50% of the proceeds");
    woken.length = 0;
    const signed = await at(CREATORS, "/agreement", {
      cookie: session,
      form: { agree: "yes", name: "Luna Park" },
    });
    expect(signed.headers.get("location")).toBe("/code?signed=1");
    const acceptance = await portal.acceptance(connection.db, luna.dealId);
    expect(acceptance).toMatchObject({
      version: "v0",
      typedName: "Luna Park",
      creatorId: luna.creatorId,
    });
    expect(acceptance?.textHash).toMatch(/^[0-9a-f]{64}$/);
    const [deal] = await creators.deals(connection.db, [luna.creatorId]);
    expect(deal?.acceptedAt).toEqual(acceptance?.acceptedAt);
    const [payee] = await payouts.payees(connection.db, [luna.creatorId]);
    expect(payee).toMatchObject({ inviteStatus: "asked", sendEmail: false, paymentMethod: "ach" });
    expect(woken).toEqual([
      ["payeesSync", tidewiseId],
      ["codesMake", tidewiseId],
    ]);
    // Signed again: nothing twice.
    await at(CREATORS, "/agreement", {
      cookie: session,
      form: { agree: "yes", name: "Luna Park" },
    });
    expect(woken).toHaveLength(2);
  });

  it("asks her to choose her code next, prefilled from her handle, and nothing before it", async () => {
    const home = await at(CREATORS, "/", { cookie: session });
    expect(home.headers.get("location")).toBe("/code");
    const page = await (await at(CREATORS, "/code?signed=1", { cookie: session })).text();
    expect(page).toContain("Signed. Thank you: now choose your code.");
    expect(page).toContain("Choose your code");
    expect(page).toContain('name="word"');
    expect(page).toContain('value="LUNA"');
    // The form works without script; the live check is a small script of the portal's own.
    expect(page).toContain('action="/code"');
    expect(page).toContain('src="/choose-code.js"');
    expect((await at(CREATORS, "/choose-code.js")).headers.get("content-type")).toContain(
      "javascript",
    );
    expect(page).not.toMatch(/piggy/i);
  });

  it("checks a word as she types: free, taken by anyone ever, or not the right shape", async () => {
    const check = async (word: string) =>
      (
        await at(CREATORS, `/code/check?word=${encodeURIComponent(word)}`, { cookie: session })
      ).json();
    expect(await check("luna")).toEqual({ free: true, word: "LUNA" });
    // Maya's, and Nell's whose code has ended: a word never comes back.
    for (const taken of ["maya", "NELL"]) {
      expect(await check(taken)).toEqual({
        free: false,
        problem: "That code is taken. Choose another.",
      });
    }
    expect(await check("luna-1")).toEqual({
      free: false,
      problem: "A code is letters and digits only, at most 20.",
    });
    expect((await at(CREATORS, "/code/check?word=luna")).status).toBe(401);
  });

  it("answers a taken word or a wrong shape on submit, without script, keeping nothing", async () => {
    const taken = await at(CREATORS, "/code", { cookie: session, form: { word: "maya" } });
    expect(taken.status).toBe(409);
    expect(await taken.text()).toContain("That code is taken. Choose another.");
    const shape = await at(CREATORS, "/code", { cookie: session, form: { word: "LU NA!" } });
    expect(shape.status).toBe(409);
    expect(await shape.text()).toContain("A code is letters and digits only, at most 20.");
    expect((await creators.get(connection.db, tidewiseId, luna.creatorId))?.word).toBeNull();
  });

  it("gives a word to the first of two who save it at once, and tells the second it's taken", async () => {
    const one = await dealt("Ola", null, null);
    const two = await dealt("Pia", null, null);
    const kept = await Promise.all([
      creators.chooseWord(connection.db, one.creatorId, "SUNNY"),
      creators.chooseWord(connection.db, two.creatorId, "SUNNY"),
    ]);
    expect(kept.filter((row) => row === "taken")).toHaveLength(1);
    expect(kept.filter((row) => typeof row === "object" && row?.word === "SUNNY")).toHaveLength(1);
  });

  it("keeps her word, wakes the worker for her code, and never takes another", async () => {
    woken.length = 0;
    const chosen = await at(CREATORS, "/code", { cookie: session, form: { word: "luna" } });
    expect(chosen.headers.get("location")).toBe("/?chosen=1");
    expect((await creators.get(connection.db, tidewiseId, luna.creatorId))?.word).toBe("LUNA");
    expect(woken).toEqual([["codesMake", tidewiseId]]);
    // Once kept, it is hers: a second choice changes nothing.
    const again = await at(CREATORS, "/code", { cookie: session, form: { word: "LUNA2" } });
    expect(again.headers.get("location")).toBe("/");
    expect((await creators.get(connection.db, tidewiseId, luna.creatorId))?.word).toBe("LUNA");
  });

  it("shows her home: her code page, her money, her payouts' set-up and her rules", async () => {
    await payouts.invited(
      connection.db,
      (await payouts.payees(connection.db, [luna.creatorId]))[0]?.id ?? "",
      {
        inviteId: "inv-1",
        onboardingUrl: "https://app-sandbox.mercury.com/recipient-onboarding/inv-1",
        status: "created",
      },
    );
    const page = await (await at(CREATORS, "/?chosen=1", { cookie: session })).text();
    expect(page).toContain("Your code is LUNA. Set up your payouts next.");
    expect(page).toContain("http://localhost:5541/luna");
    expect(page).toContain("Your code is LUNA.");
    expect(page).toContain("Earned");
    expect(page).toContain("$0.00");
    expect(page).toContain("https://app-sandbox.mercury.com/recipient-onboarding/inv-1");
    expect(page).toContain("Never call any tide, time or swim");
    expect(page).toContain("You signed agreement v0");
    expect(page).not.toMatch(/piggy/i);
  });
});
