import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { totpCode } from "@piggy/api/testing";
import { connect, emails } from "@piggy/db";
import { tools } from "@piggy/registry";
import { expect, test } from "@playwright/test";
import { signIn } from "./sign-in.ts";

/**
 * Every page, light and dark, at 1440 and 375 wide, into `PIGGY_PICTURES_DIR`.
 * Run against a console with data: `PIGGY_PICTURES=1 pnpm exec playwright test --project pictures`.
 * `PIGGY_PICTURES_RUN` names the runs to picture, comma-separated.
 * `PIGGY_PICTURES_PROJECT` names the project whose page is pictured (Tidewise by default), and
 * `PIGGY_PICTURES_ONLY` keeps only the pages whose names start with one of its comma-separated prefixes.
 * `19-key-once` makes an agent on the console at each theme and width, to picture its key shown once.
 * `18-two-factor` turns the owner's two-factor on at each theme and width, picturing it off, its QR
 * code, its backup codes and on, then turns it off again with a code.
 * `22-unsubscribe` opens `PIGGY_PICTURES_UNSUBSCRIBE`, a page outside the console.
 */
const out = process.env.PIGGY_PICTURES_DIR ?? "pictures";
const runIds = (process.env.PIGGY_PICTURES_RUN ?? "").split(",").filter(Boolean);
const watchId = process.env.PIGGY_PICTURES_WATCH;
const project = process.env.PIGGY_PICTURES_PROJECT ?? "tidewise";
const only = (process.env.PIGGY_PICTURES_ONLY ?? "").split(",").filter(Boolean);
/** `PIGGY_PICTURES_CREATOR`: the creator whose page is pictured (`e2e/pictures-creators.ts` prints Maya's). */
const creatorId = process.env.PIGGY_PICTURES_CREATOR;
/** `PIGGY_PICTURES_PAYEE`: a creator whose invite is open (`e2e/pictures-payouts.ts` prints Luna's). */
const payeeId = process.env.PIGGY_PICTURES_PAYEE;
/** `PIGGY_PICTURES_THREAD`: the thread whose page is pictured (`e2e/pictures-outreach.ts` prints Maya's). */
const threadId = process.env.PIGGY_PICTURES_THREAD;
/** `PIGGY_PICTURES_UNSUBSCRIBE`: an unsubscribe link's path, pictured as its person opens it: one button. */
const unsubscribePath = process.env.PIGGY_PICTURES_UNSUBSCRIBE;
/** `PIGGY_PICTURES_UNSUBSCRIBED`: the path of a link already used, pictured as it says so. */
const unsubscribedPath = process.env.PIGGY_PICTURES_UNSUBSCRIBED;
/** `PIGGY_PICTURES_LISTING`: the Listing page's search, such as `&version=…&compare=…`. */
const listingSearch = process.env.PIGGY_PICTURES_LISTING ?? "";

const allPages: { name: string; path: string }[] = [
  { name: "01-home", path: "/" },
  { name: "02-tools", path: "/tools" },
  ...tools.flatMap((tool) => [
    { name: `03-tool-${tool.id}`, path: `/tools/${tool.id}` },
    { name: `04-tool-${tool.id}-tidewise`, path: `/tools/${tool.id}?project=tidewise` },
  ]),
  { name: "05-runs", path: "/runs" },
  ...runIds.map((id, index) => ({ name: `06-run-${index + 1}`, path: `/runs/${id}` })),
  { name: "07-watches", path: "/watches" },
  { name: "08-watch-new", path: "/watches/new?project=tidewise" },
  ...(watchId ? [{ name: "09-watch", path: `/watches/${watchId}` }] : []),
  { name: "10-projects", path: "/projects" },
  { name: "11-project-new", path: "/projects/new" },
  { name: `12-project-${project}`, path: `/projects/${project}?project=${project}` },
  { name: "13-settings", path: "/settings" },
  { name: "14-project-tidewise-terms", path: "/projects/tidewise/terms?project=tidewise" },
  {
    name: "15-project-tidewise-listing",
    path: `/projects/tidewise/listing?project=tidewise${listingSearch}`,
  },
  { name: `16-project-${project}-links`, path: `/projects/${project}/links?project=${project}` },
  { name: "16-project-tidewise-numbers", path: "/projects/tidewise/numbers?project=tidewise" },
  ...(project === "tidewise"
    ? []
    : [
        {
          name: `17-project-${project}-numbers`,
          path: `/projects/${project}/numbers?project=${project}`,
        },
        {
          name: `17-project-${project}-numbers-90`,
          path: `/projects/${project}/numbers?project=${project}&window=%2290%22`,
        },
      ]),
  {
    name: `17-project-${project}-moments`,
    path: `/projects/${project}/moments?project=${project}`,
  },
  {
    name: `18-project-${project}-changes`,
    path: `/projects/${project}/changes?project=${project}`,
  },
  { name: "19-waiting", path: "/waiting" },
  { name: "19-agents", path: "/agents" },
  { name: "19-agent-assistant", path: "/agents/assistant" },
  { name: "19-tasks", path: "/tasks" },
  { name: "21-creators", path: `/projects/${project}/creators?project=${project}` },
  ...(creatorId
    ? [
        {
          name: "21-creator-maya",
          path: `/projects/${project}/creators/${creatorId}?project=${project}`,
        },
      ]
    : []),
  { name: "21-program", path: `/projects/${project}/program?project=${project}` },
  { name: "21-waiting-deal", path: "/waiting" },
  { name: "23-payouts", path: `/projects/${project}/payouts?project=${project}` },
  { name: "23-waiting-within", path: "/waiting" },
  { name: "23-waiting-over", path: "/waiting" },
  ...(creatorId
    ? [
        {
          name: "23-creator-maya",
          path: `/projects/${project}/creators/${creatorId}?project=${project}`,
        },
      ]
    : []),
  ...(payeeId
    ? [
        {
          name: "23-creator-luna",
          path: `/projects/${project}/creators/${payeeId}?project=${project}`,
        },
      ]
    : []),
  { name: "22-outreach", path: `/projects/${project}/outreach?project=${project}` },
  { name: "22-waiting-pitch", path: "/waiting" },
  ...(threadId
    ? [{ name: "22-thread", path: `/projects/${project}/outreach/${threadId}?project=${project}` }]
    : []),
];
const wanted = (name: string) =>
  only.length === 0 || only.some((prefix) => name.startsWith(prefix));
const pages = allPages.filter((page) => wanted(page.name));
const themes = ["light", "dark"] as const;
const widths = [1440, 375] as const;

test("every page, in both themes, at both widths", async ({ browser }) => {
  test.setTimeout(10 * 60_000);
  mkdirSync(out, { recursive: true });
  for (const theme of themes) {
    for (const width of widths) {
      const context = await browser.newContext({
        viewport: { width, height: width === 375 ? 812 : 900 },
        colorScheme: theme,
      });
      await context.addInitScript((t) => localStorage.setItem("piggy.theme", t), theme);
      const page = await context.newPage();
      await page.goto("/sign-in");
      await page.waitForLoadState("networkidle");
      if (wanted("00-sign-in")) {
        await page.screenshot({
          path: join(out, `00-sign-in-${theme}-${width}.png`),
          fullPage: true,
        });
      }
      await signIn(page);
      for (const { name, path } of pages) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        await expect(page.locator("main h1").first()).toBeVisible();
        await page.screenshot({ path: join(out, `${name}-${theme}-${width}.png`), fullPage: true });
      }
      // Pages outside the console: an unsubscribe link opened, and one already used.
      for (const [name, path, heading] of [
        ["22-unsubscribe", unsubscribePath, "Unsubscribe from"],
        ["22-unsubscribed", unsubscribedPath, "You won't hear from"],
      ] as const) {
        if (!path || !wanted(name)) continue;
        await page.goto(path);
        await expect(page.locator("h1")).toContainText(heading);
        await page.screenshot({ path: join(out, `${name}-${theme}-${width}.png`), fullPage: true });
      }
      if (wanted("19-key-once")) {
        // An agent made on the console: its key, shown once.
        await page.goto("/agents");
        await page.getByRole("button", { name: "Make an agent" }).click();
        await page.getByLabel("Name").fill(`scout-${theme}-${width}`);
        await page.getByLabel("Title").fill("Scout");
        await page.getByRole("button", { name: "Make the agent" }).click();
        await expect(page.getByText("Scout's key, shown once")).toBeVisible();
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({
          path: join(out, `19-key-once-${theme}-${width}.png`),
          fullPage: true,
        });
      }
      if (wanted("18-two-factor")) {
        const shot = (state: string) =>
          page.screenshot({
            path: join(out, `18-two-factor-${state}-${theme}-${width}.png`),
            fullPage: true,
          });
        const password = process.env.PIGGY_TEST_OWNER_PASSWORD ?? "";
        const card = page.locator("[data-slot=card]", { hasText: "Two-factor" });
        await page.goto("/settings");
        await expect(card.getByRole("button", { name: "Turn on two-factor" })).toBeVisible();
        await shot("1-off");
        await card.getByRole("button", { name: "Turn on two-factor" }).click();
        await card.getByLabel("Password").fill(password);
        await card.getByRole("button", { name: "Continue" }).click();
        const secret = await card.getByRole("textbox", { name: "Secret" }).inputValue();
        await shot("2-qr");
        await card.getByLabel("Code from the app").fill(totpCode(secret));
        await card.getByRole("button", { name: "Confirm" }).click();
        await expect(card.getByRole("list", { name: "Backup codes" })).toBeVisible();
        await shot("3-codes");
        await card.getByRole("button", { name: "I've saved them" }).click();
        await expect(card.getByRole("button", { name: "Turn off two-factor" })).toBeVisible();
        await shot("4-on");
        await card.getByRole("button", { name: "Turn off two-factor" }).click();
        await card.getByLabel("Password").fill(password);
        await card.getByLabel("Code from the app, or a backup code").fill(totpCode(secret));
        await card.getByRole("button", { name: "Turn off" }).click();
        await expect(card.getByRole("button", { name: "Turn on two-factor" })).toBeVisible();
      }
      await context.close();
    }
  }
});

/**
 * **The creators' portal**, outside the console, on its own
 * port (`PIGGY_PICTURES_PORTAL`): the code page as an iPhone, an Android
 * phone and a computer, the terms, the sign-in an
 * invitation opens (`PIGGY_PICTURES_INVITATION`), the agreement (Ava,
 * unsigned), Maya's home and a statement (`PIGGY_PICTURES_STATEMENT`),
 * each in light and dark at 1440 and 375. Signing in reads each link from
 * the look database's email (`DATABASE_URL`), as the creator's inbox would.
 */
const portalPort = process.env.PIGGY_PICTURES_PORTAL;
test("the creators' portal, in both themes, at both widths", async ({ browser }) => {
  test.skip(!portalPort, "PIGGY_PICTURES_PORTAL names the portal's port");
  test.setTimeout(10 * 60_000);
  mkdirSync(out, { recursive: true });
  const go = `http://localhost:${portalPort}`;
  const creators = `http://127.0.0.1:${portalPort}`;
  const agents = {
    iphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    android:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
    desktop:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  };
  const { db, close } = connect(process.env.DATABASE_URL ?? "");
  /** Signs a creator in through the page, the link read from their email; the cookies kept for every picture. */
  const signedIn = async (email: string, invitation?: string) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(invitation ? `${creators}${invitation}` : `${creators}/sign-in`);
    if (!invitation) await page.getByLabel("Email").fill(email);
    const before = (await emails.latestTo(db, "sign_in", email))?.id;
    await page.getByRole("button", { name: "Email me a link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    let link = "";
    await expect(async () => {
      const mail = await emails.latestTo(db, "sign_in", email);
      expect(mail?.id).not.toBe(before);
      link = /Sign in: (\S+)/.exec(mail?.textBody ?? "")?.[1] ?? "";
    }).toPass({ timeout: 10_000 });
    await page.goto(link);
    const state = await context.storageState();
    await context.close();
    return state;
  };
  try {
    const invitation = process.env.PIGGY_PICTURES_INVITATION ?? "";
    const maya = await signedIn("maya@example.com");
    const ava = await signedIn("ava@example.com", invitation);
    const shots: {
      name: string;
      url: string;
      ua: keyof typeof agents;
      as?: typeof maya;
      heading: string;
    }[] = [
      {
        name: "24-code-iphone",
        url: `${go}/maya`,
        ua: "iphone",
        heading: "1 month of Tidewise, free",
      },
      {
        name: "24-code-android",
        url: `${go}/maya`,
        ua: "android",
        heading: "1 month of Tidewise, free",
      },
      {
        name: "24-code-desktop",
        url: `${go}/maya`,
        ua: "desktop",
        heading: "1 month of Tidewise, free",
      },
      { name: "24-terms", url: `${go}/terms`, ua: "desktop", heading: "The offer's terms" },
      {
        name: "24-sign-in",
        url: `${creators}${invitation}`,
        ua: "iphone",
        heading: "Welcome, Ava Reyes",
      },
      {
        name: "24-agreement",
        url: `${creators}/agreement`,
        ua: "iphone",
        as: ava,
        heading: "Your agreement with Tidewise",
      },
      { name: "24-home", url: `${creators}/`, ua: "iphone", as: maya, heading: "Maya Sun" },
      {
        name: "24-statement",
        url: `${creators}/statements/${process.env.PIGGY_PICTURES_STATEMENT ?? ""}`,
        ua: "iphone",
        as: maya,
        heading: "September 2026",
      },
    ];
    for (const theme of themes) {
      for (const width of widths) {
        for (const shot of shots.filter((s) => wanted(s.name))) {
          const context = await browser.newContext({
            viewport: { width, height: width === 375 ? 812 : 900 },
            colorScheme: theme,
            userAgent: agents[shot.ua],
            ...(shot.as ? { storageState: shot.as } : {}),
          });
          const page = await context.newPage();
          await page.goto(shot.url);
          await expect(page.locator("h1")).toContainText(shot.heading);
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({
            path: join(out, `${shot.name}-${theme}-${width}.png`),
            fullPage: true,
          });
          await context.close();
        }
      }
    }
  } finally {
    await close();
  }
});
