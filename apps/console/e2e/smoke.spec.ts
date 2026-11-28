import { totpCode } from "@piggy/api/testing";
import { RECORDED_ACCOUNT } from "@piggy/connector-mercury";
import { addDays, weekOf } from "@piggy/core";
import { programOfferRules } from "@piggy/creators";
import { codes, connect, creators, emails, openQueue } from "@piggy/db";
import { testDatabaseUrl } from "@piggy/db/testing";
import { sampleLedger } from "@piggy/ledger-sample";
import { writeSample } from "@piggy/ledger-sample/write";
import { expect, test } from "@playwright/test";
import type { Comparison, Summary } from "../src/lib/api.ts";
import { verdictBadges } from "../src/lib/changes.ts";
import { dayLabel, number } from "../src/lib/format.ts";
import { signIn } from "./sign-in.ts";

test("sign in, run with no project, run again with Tidewise, file the first into Tidewise", async ({
  page,
}) => {
  await signIn(page);

  // The tool with no project: nothing pre-filled.
  await page.getByRole("link", { name: "Tools" }).first().click();
  await page.getByRole("link", { name: "Open" }).first().click();
  await expect(page.getByRole("heading", { name: "App Store search" })).toBeVisible();
  await expect(page.getByLabel("Term")).toHaveValue("");
  await page.getByLabel("Term").fill("uv index");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}/);
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByText(/Of the top 10, \d+ have 1,000 or more ratings/)).toBeVisible();
  await expect(page.getByText("The first run of this input")).toBeVisible();
  const firstRun = page.url();

  // Tidewise chosen: the same tool opens pre-filled with Tidewise's first term and country.
  await page.getByRole("button", { name: "Choose a project" }).click();
  await page.getByRole("menuitem", { name: "Tidewise" }).click();
  await expect(page).toHaveURL(/project=tidewise/);
  await page.getByRole("link", { name: "Tools" }).first().click();
  await expect(page).toHaveURL(/\/tools\?project=tidewise/);
  await page.getByRole("link", { name: "Open" }).first().click();
  await expect(page.getByLabel("Term")).toHaveValue("uv index");
  await expect(page.getByRole("combobox", { name: "Country" })).toHaveText(/United States/);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByText("Filed in Tidewise")).toBeVisible();
  // Same input as the first run, so the move against it is shown.
  await expect(page.getByText("Compared with the same input")).toBeVisible();

  // The first run, filed into Tidewise later.
  await page.goto(firstRun);
  await expect(page.getByText("Filed in Tidewise")).toHaveCount(0);
  await page.getByRole("button", { name: "File into a project" }).click();
  await expect(page.getByText("Filed in Tidewise")).toBeVisible();
});

test("the store's suggestions for a term, then again to see what moved", async ({ page }) => {
  await signIn(page);
  await page.goto("/tools/appstore-suggestions");
  await expect(page.getByRole("heading", { name: "App Store suggestions" })).toBeVisible();
  await page.getByLabel("Term").fill("UV Index");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByText('"uv index" is at position 2 of its own suggestions.')).toBeVisible();
  await expect(page.getByRole("cell", { name: "uv index widget", exact: true })).toBeVisible();
  await expect(page.getByText(/the unofficial endpoint the store itself calls/)).toBeVisible();

  await page.getByRole("button", { name: "Run again" }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByText("Compared with the same input")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Move" })).toBeVisible();
});

test("from a search row, open a competitor's listing, run it twice, and add another app to Tidewise", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/tools/appstore-search?project=tidewise");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();

  // The seed made UVLens one of Tidewise's competitors; SunSafe is not one yet.
  const uvlens = page.getByRole("row", { name: /UVLens - UV Index/ });
  await expect(uvlens.getByText("Competitor")).toBeVisible();
  const sunsafe = page.getByRole("row", { name: /SunSafe: UV Index & Tanning/ });
  await sunsafe.getByRole("button", { name: "Add to competitors" }).click();
  await expect(sunsafe.getByText("Competitor")).toBeVisible();

  // The row's listing opens pre-filled with that app and the run's country.
  await uvlens.getByRole("link", { name: "Listing" }).click();
  await expect(page.getByRole("heading", { name: "App Store listing" })).toBeVisible();
  await expect(page.getByLabel("App id")).toHaveValue("1060878359");
  await expect(page.getByRole("combobox", { name: "Country" })).toHaveText(/United States/);
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByRole("link", { name: "UVLens - UV Index" })).toBeVisible();
  await expect(page.getByText("What's new in 3.17.0")).toBeVisible();
  await expect(page.getByText("The first run of this input")).toBeVisible();

  // Again: the growth line against the run before.
  await page.getByRole("button", { name: "Run again" }).click();
  await expect(page.getByText("Compared with the same input")).toBeVisible();
  await expect(
    page.getByText(/^Since .*: no new ratings, the same rating, the same version\.$/),
  ).toBeVisible();

  // With Tidewise chosen, the listing tool opens on its first competitor.
  await page.goto("/tools/appstore-app?project=tidewise");
  await expect(page.getByLabel("App id")).toHaveValue("1060878359");
});

test("an app's reviews: the complaints, the wishes, and the record growing run by run", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/tools/appstore-reviews");
  await expect(page.getByRole("heading", { name: "App Store reviews" })).toBeVisible();
  await page.getByLabel("App id").fill("1100568288");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByRole("heading", { name: "This run: 10 reviews" })).toBeVisible();
  await expect(page.getByText("Complaint", { exact: true })).toHaveCount(1);
  await expect(
    page.getByText("10 distinct reviews across 1 run: 1 complaint, 4 wishes."),
  ).toBeVisible();
  await expect(page.getByText(/^“I wish there was a way for it to track/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "In 4–5 stars" })).toBeVisible();

  // Again: the same ten reviews, so the record holds ten across two runs.
  await page.getByRole("button", { name: "Run again" }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(
    page.getByText("10 distinct reviews across 2 runs: 1 complaint, 4 wishes."),
  ).toBeVisible();
});

test("Google's suggestions for a term, as they came, and what the store suggests too", async ({
  page,
}) => {
  await signIn(page);
  // The store's run of the same term and country, for the shared line.
  await page.goto("/tools/appstore-suggestions");
  await page.getByLabel("Term").fill("uv index");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();

  await page.goto("/tools/web-suggestions");
  await expect(page.getByRole("heading", { name: "Web suggestions" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Language" })).toHaveText(/English/);
  await page.getByLabel("Term").fill("UV Index");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByText('"uv index" is at position 2 of its own suggestions.')).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "uv index today st louis", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/Google localizes them to where the request comes from/),
  ).toBeVisible();
  await expect(
    page.getByText(/The App Store suggests 2 of these too \(.*\): uv index, uv index now\./),
  ).toBeVisible();
});

test("Tidewise's keyword field, packed from its title, subtitle and terms", async ({ page }) => {
  await signIn(page);
  await page.goto("/tools/keyword-field?project=tidewise");
  await expect(page.getByRole("heading", { name: "Keyword field" })).toBeVisible();
  // Tidewise's six terms are pre-filled; the listing's two fields come from the form.
  await expect(page.getByLabel("Terms")).toHaveValue(/^uv index\n[\s\S]*\nbeach weather$/);
  await page.getByLabel("Title", { exact: true }).fill("Tidewise: Tide Times & Charts");
  await page.getByLabel("Subtitle").fill("The beach's tides and UV index");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  await expect(page.getByText("surf,forecast,weather", { exact: true })).toBeVisible();
  await expect(page.getByText("21 of 100 characters, 79 to spare.")).toBeVisible();
  await expect(page.getByRole("row", { name: /tide times free/ })).toContainText("Missing free");
  await expect(page.getByRole("row", { name: "beach in the subtitle" })).toBeVisible();
});

test("Moments in Australia: National Skin Cancer Action Week, ready thirty days ahead", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/tools/moments?project=tidewise");
  await expect(page.getByRole("heading", { name: "Moments" })).toBeVisible();
  // Tidewise's first country and its subjects are pre-filled.
  const countryChoice = page.getByRole("combobox", { name: "Country" });
  await expect(countryChoice).toHaveText(/United States/);
  await expect(page.getByRole("checkbox", { name: "sun" })).toBeChecked();
  await countryChoice.click();
  await page.getByRole("option", { name: "Australia (au)" }).click();
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Succeeded")).toBeVisible();
  const week = page.getByRole("listitem", { name: "National Skin Cancer Action Week" });
  await expect(week).toContainText("Sun, Nov 15 – Sun, Nov 22");
  await expect(week).toContainText("Post by Fri, Oct 16");
  await expect(
    page.getByRole("listitem", { name: "December solstice: summer begins" }),
  ).toContainText("Tue, Dec 22");
});

// Before the connections step: RevenueCat has an importer, and no key is saved yet.
test("Tidewise's imports: every source listed, each importer waiting for its connection, so Run now waits", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/projects/tidewise?project=tidewise");
  const list = page.getByRole("list", { name: "Imports" });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  const revenueCat = list.getByRole("listitem", { name: "RevenueCat" });
  await expect(revenueCat).toContainText("Connect RevenueCat first.");
  await expect(revenueCat).toContainText("Never imported");
  const appStore = list.getByRole("listitem", { name: "App Store Connect" });
  await expect(appStore).toContainText("Connect App Store Connect first.");
  await expect(appStore).not.toContainText("Piggy can't import");
  const searchConsole = list.getByRole("listitem", { name: "Search Console" });
  await expect(searchConsole).toContainText("Connect Search Console first.");
  await expect(searchConsole).not.toContainText("Piggy can't import");
  await expect(list.getByRole("button", { name: "Run now" })).toHaveCount(3);
  for (const button of await list.getByRole("button", { name: "Run now" }).all()) {
    await expect(button).toBeDisabled();
  }
});

test("Tidewise's connections: RevenueCat's settings saved with a fake key, which shows as saved and never again", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/projects/tidewise?project=tidewise");
  await expect(page.getByRole("heading", { name: "Connections" })).toBeVisible();
  const card = page.getByRole("region", { name: "RevenueCat" });
  await expect(card.getByText("Not connected")).toBeVisible();

  await card.getByLabel("Project id").fill("proj1ab2c3d4");
  await card.getByLabel(/Secret API key/).fill("sk_fake0000smoke0000");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await expect(card.getByText("Not checked", { exact: true })).toBeVisible();
  await expect(card.getByLabel(/Secret API key/)).toHaveValue("");

  // Again from the server: the settings kept, the key only "saved". Never checked: that would reach RevenueCat.
  await page.reload();
  await expect(card.getByLabel("Project id")).toHaveValue("proj1ab2c3d4");
  await expect(card.getByText("Saved", { exact: true })).toBeVisible();
  await expect(card.getByLabel(/Secret API key/)).toHaveValue("");
  await expect(page.getByText("sk_fake0000smoke0000")).toHaveCount(0);

  // Its webhook waits for a public address; its header can be made now the key is saved.
  const webhook = card.getByRole("region", { name: "RevenueCat webhook" });
  await expect(webhook.getByText("Needs a public address", { exact: true })).toBeVisible();
  await expect(webhook).toContainText("/api/hooks/revenuecat/tidewise");
  await expect(webhook.getByRole("button", { name: "Make the header value" })).toBeEnabled();
});

test("Tidewise's listing: pack the keywords into the seed's draft, save a version, and compare it with the seed's", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/projects/tidewise?project=tidewise");
  await page.getByRole("main").getByRole("link", { name: "Listing" }).click();
  await expect(page.getByRole("heading", { name: "Tidewise · Listing" })).toBeVisible();
  // The seed's draft: its name, its subtitle and its keyword field.
  await expect(page.getByText("Editing from version 1 (draft)")).toBeVisible();
  const keywords = page.getByLabel("Keywords", { exact: true });
  await expect(keywords).toHaveValue(
    "widget,reminder,surf,fishing,sun,moon,swell,forecast,weather",
  );
  await expect(page.getByRole("row", { name: /tide times free/ })).toContainText("Missing free");

  // Packed from Tidewise's six terms: the run is filed into Tidewise, and its field drops in unsaved.
  await page.getByRole("button", { name: "Pack the keywords" }).click();
  await expect(keywords).toHaveValue("surf,forecast,weather");
  await expect(
    page.getByText(/^Packed from the name, the subtitle and Tidewise's terms/),
  ).toBeVisible();
  await expect(page.getByText(/^Unsaved changes\./)).toBeVisible();

  await page.getByLabel("Note").fill("packed from Tidewise's six terms");
  await page.getByRole("button", { name: "Save as version 2" }).click();
  await expect(page.getByText("Editing from version 2 (draft)")).toBeVisible();
  await expect(page.getByRole("cell", { name: "packed from Tidewise's six terms" })).toBeVisible();

  // The two side by side: only the keywords moved, and the score did not.
  await page.getByRole("checkbox", { name: "Compare version 1" }).click();
  await page.getByRole("checkbox", { name: "Compare version 2" }).click();
  await expect(page.getByRole("heading", { name: "Version 1 and version 2" })).toBeVisible();
  await expect(page.getByText("− widget, reminder, fishing, sun, moon, swell")).toBeVisible();
  await expect(page.getByText("changed", { exact: true })).toHaveCount(1);
  await expect(page.getByText("Version 1 covers 5 of 6 terms; version 2, 5.")).toBeVisible();
});

test("Tidewise's terms: each term's demand from the latest runs, and a suggested term added", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/projects/tidewise?project=tidewise");
  await page.getByRole("main").getByRole("link", { name: "Terms" }).click();
  await expect(page.getByRole("heading", { name: "Tidewise · Terms" })).toBeVisible();
  await expect(page.getByText(/^\d+ runs?, about (a minute|\d+ minutes)$/)).toBeVisible();
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText(/^Queued \d+ runs?\.$/)).toBeVisible();

  // The first country, the US: "uv index" from the store's, the search's and Google's recordings.
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "uv index", exact: true }) });
  await expect(row.getByRole("link", { name: "at 2" })).toHaveCount(2);
  await expect(row.getByText(/\d+ of 10 established/)).toBeVisible();
  await expect(row.getByText("competitor").first()).toBeVisible();

  // The term both the store and the web suggest comes first; adding it moves it into the board.
  const candidate = page.getByRole("row").filter({ hasText: "store and web" });
  await expect(candidate).toContainText("uv index now");
  await candidate.getByRole("button", { name: "Add to terms" }).click();
  await expect(page.getByRole("cell", { name: "uv index now", exact: true })).toBeVisible();
  await expect(page.getByText("store and web")).toHaveCount(0);
});

test("Tidewise's links: a city page's link, its URL without the provider token and why, copied", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);
  await page.goto("/projects/tidewise?project=tidewise");
  await page.getByRole("main").getByRole("link", { name: "Links" }).click();
  await expect(page.getByRole("heading", { name: "Tidewise · Links" })).toBeVisible();
  await expect(page.getByText(/^No links yet/)).toBeVisible();

  await expect(page.getByRole("combobox", { name: "Channel" })).toHaveText(/City page/);
  await page.getByLabel("Name").fill("Sydney");
  await page.getByRole("button", { name: "New link" }).click();
  const row = page.getByRole("list", { name: "Links" }).getByRole("listitem", { name: "Sydney" });
  await expect(row.getByText("city-sydney", { exact: true })).toBeVisible();

  // Before launch: no provider token and no app id, each left out and said once.
  const url = "https://apps.apple.com/app/apple-store/id?ct=city-sydney&mt=8";
  await expect(row.getByText(url, { exact: true })).toBeVisible();
  await expect(
    page.getByText(/^The provider token \(pt\) is missing from every link/),
  ).toBeVisible();
  await expect(page.getByText(/^The App Store id is missing from every link/)).toBeVisible();
  await expect(row.getByText("The QR code waits for the whole link.")).toBeVisible();
  await expect(page.getByText(/^Apple shows each number only once it reaches 5/)).toBeVisible();

  await row.getByRole("button", { name: "Copy the link for Sydney" }).click();
  await expect(row.getByText("Copied")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
});

test("Tidewise's numbers, from the sample ledger: the funnel's five counts, a weekly cohort, and the series by week", async ({
  page,
}) => {
  // The sample ledger, into the smoke's own database, through the one write path.
  await writeSample(testDatabaseUrl("e2e"));
  await signIn(page);
  // The summary carries the cohorts' grain, which is the week's by default.
  const loaded = page.waitForResponse(
    (response) =>
      response.url().includes("/api/projects/tidewise/ledger/summary") &&
      response.url().includes("grain=week") &&
      response.ok(),
  );
  // The sample's last 28 days, by date: the page's default window ends yesterday, which
  // passes the sample's fixed last day, and a window past it has no numbers to show.
  const { until } = sampleLedger().window;
  const dates = new URLSearchParams({
    project: "tidewise",
    from: JSON.stringify(addDays(until, -27)),
    until: JSON.stringify(until),
  });
  await page.goto(`/projects/tidewise/numbers?${dates}`);
  await expect(page.getByRole("heading", { name: "Tidewise · Numbers" })).toBeVisible();
  const summary: Summary = await (await loaded).json();

  // The five steps, each with the count the api made; none unknown on the sample.
  const funnel = page.getByRole("list", { name: "Funnel" });
  expect(summary.funnel).toHaveLength(5);
  for (const step of summary.funnel) {
    expect(step.count).not.toBeNull();
    await expect(funnel.getByLabel(step.title, { exact: true })).toContainText(
      number(step.count ?? 0),
    );
  }

  // The cohorts' first row: a week, by default, beginning on its Monday, with its size.
  const first = summary.cohorts.held ? summary.cohorts.cohorts[0] : undefined;
  if (!first) throw new Error("the sample's cohorts are held, with a cohort in the window");
  expect(summary.cohorts.grain).toBe("week");
  expect(weekOf(first.cohort)).toBe(first.cohort);
  await expect(page.getByRole("combobox", { name: "Cohort grain" })).toHaveText(/By week/);
  await expect(
    page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: dayLabel(first.cohort), exact: true }) }),
  ).toContainText(number(first.size));

  // The series by week: its own grain moves into the URL, and the chart is read by week.
  const byWeek = page.waitForResponse(
    (response) =>
      response.url().includes("/api/projects/tidewise/ledger/series") &&
      response.url().includes("grain=week") &&
      response.ok(),
  );
  await page.getByRole("combobox", { name: "Grain", exact: true }).click();
  await page.getByRole("option", { name: "By week" }).click();
  await expect(page).toHaveURL(/grain=week/);
  const weekly = (await (await byWeek).json()) as { series: { grain: string } };
  expect(weekly.series.grain).toBe("week");
});

test("Tidewise's changes, on the sample ledger: one added by hand, a question asked of it, and its verdict", async ({
  page,
}) => {
  await writeSample(testDatabaseUrl("e2e"));
  await signIn(page);
  await page.goto("/projects/tidewise/changes?project=tidewise");
  await expect(page.getByRole("heading", { name: "Tidewise · Changes" })).toBeVisible();
  await expect(
    page.getByText(/^None yet\. Marking a listing version live records one here/),
  ).toBeVisible();

  await page.getByRole("button", { name: "Add a change" }).click();
  await page.getByLabel("Day").fill("2026-10-01");
  await page.getByLabel("Title").fill("New screenshots");
  await page.getByRole("button", { name: "Add the change" }).click();
  const change = page
    .getByRole("list", { name: "Changes" })
    .getByRole("listitem", { name: "New screenshots" });
  await expect(change).toContainText("Thu, Oct 1");

  // Asked with the defaults: downloads from page views, fourteen days a side, two left out.
  const question = "Do the new screenshots turn more page views into downloads?";
  await change.getByRole("button", { name: "Ask a question" }).click();
  await change.getByLabel("Question", { exact: true }).fill(question);
  const answered = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/projects/tidewise/changes") &&
      response.request().method() === "GET" &&
      response.ok(),
  );
  await change.getByRole("button", { name: "Ask", exact: true }).click();
  const { changes } = (await (await answered).json()) as {
    changes: { experiments: { question: string; result: Pick<Comparison, "verdict"> }[] }[];
  };
  const asked = changes[0]?.experiments[0];
  if (!asked) throw new Error("the change's question came back with it");
  expect(asked.question).toBe(question);

  // The verdict the api computed, as its badge, with the two sides' fractions and the caveat.
  const result = change.getByRole("listitem", { name: question });
  await expect(
    result.getByText(verdictBadges[asked.result.verdict].label, { exact: true }),
  ).toBeVisible();
  await expect(result).toContainText("Before, Sep 17 – Sep 30");
  await expect(result).toContainText("After, Oct 3 – Oct 16");
  await expect(result).toContainText("14 days of 14 with data");
  await expect(result).toContainText(
    "Before and after isn't a controlled test: anything else that changed in these weeks, the season included, moves this rate too.",
  );
});

test("make an agent on the console, see its key once, and approve a change it proposed through /mcp", async ({
  page,
  request,
}) => {
  await signIn(page);
  await page.getByRole("link", { name: "Agents" }).first().click();
  await page.getByRole("button", { name: "Make an agent" }).click();
  await page.getByLabel("Name").fill("assistant");
  await page.getByLabel("Title").fill("Assistant");
  await page.getByRole("checkbox", { name: "Propose" }).click();
  await page.getByRole("button", { name: "Make the agent" }).click();

  // The key, once: a door key and the address to give the agent.
  await expect(page.getByText("Assistant's key, shown once")).toBeVisible();
  const key = await page.getByLabel("Key", { exact: true }).inputValue();
  const address = await page.getByLabel("MCP address").inputValue();
  expect(key).toMatch(/^pig_[A-Za-z0-9_-]{43}$/);
  expect(address).toMatch(/\/mcp$/);
  await page.getByRole("button", { name: "I've saved it" }).click();
  await expect(page.getByText("Assistant's key, shown once")).toHaveCount(0);
  const row = page.getByRole("row", { name: /Assistant/ });
  await expect(row).toContainText(`${key.slice(0, 8)}…`);
  await page.reload();
  await expect(page.getByText(key)).toHaveCount(0);

  // The agent, through the door: a plain JSON-RPC call with its key.
  const proposed = await request.post(address, {
    headers: {
      authorization: `Bearer ${key}`,
      accept: "application/json, text/event-stream",
    },
    data: {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "changes.propose",
        arguments: {
          project: "tidewise",
          day: "2026-10-30",
          kind: "post",
          title: "Maya's first video",
          idempotencyKey: "smoke-1",
        },
      },
    },
  });
  expect(proposed.status()).toBe(200);
  const reply = (await proposed.json()) as {
    result: { isError?: boolean; structuredContent: { proposal: { status: string } } };
  };
  expect(reply.result.isError ?? false).toBe(false);
  expect(reply.result.structuredContent.proposal.status).toBe("waiting");

  // The owner approves it on the console; approving records the change.
  await page.getByRole("link", { name: "Waiting on you" }).click();
  const waiting = page
    .getByRole("list", { name: "Waiting" })
    .getByRole("listitem", { name: "2026-10-30 · post: Maya's first video" });
  await expect(waiting).toContainText("From Assistant");
  await waiting.getByRole("button", { name: "Approve" }).click();
  const decided = page
    .getByRole("list", { name: "Decided" })
    .getByRole("listitem", { name: "2026-10-30 · post: Maya's first video" });
  await expect(decided.getByText("Approved", { exact: true })).toBeVisible();
  await decided.getByRole("link", { name: "Recorded on Tidewise's Changes" }).click();
  await expect(
    page
      .getByRole("list", { name: "Changes" })
      .getByRole("listitem", { name: "Maya's first video" }),
  ).toBeVisible();
});

test("two-factor: turned on with a code, out and back in with one, then off again", async ({
  page,
}) => {
  const password = process.env.PIGGY_TEST_OWNER_PASSWORD ?? "";
  await signIn(page);
  await page.getByRole("link", { name: "Settings" }).first().click();
  const card = page.locator("[data-slot=card]", { hasText: "Two-factor" });
  await card.getByRole("button", { name: "Turn on two-factor" }).click();
  await card.getByLabel("Password").fill(password);
  await card.getByRole("button", { name: "Continue" }).click();

  // The QR code and its secret; the test is the phone, making the code from the secret.
  await expect(card.getByRole("img", { name: "QR code for an authenticator app" })).toBeVisible();
  const secret = await card.getByRole("textbox", { name: "Secret" }).inputValue();
  await card.getByLabel("Code from the app").fill(totpCode(secret));
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(card.getByRole("list", { name: "Backup codes" }).getByRole("listitem")).toHaveCount(
    10,
  );
  await card.getByRole("button", { name: "I've saved them" }).click();
  await expect(card.getByText("On", { exact: true })).toBeVisible();

  // Out, and back in: the password, then a code.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel("Email").fill(process.env.PIGGY_TEST_OWNER_EMAIL ?? "");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter the code from your authenticator app")).toBeVisible();
  await page.getByLabel("Code").fill(totpCode(secret));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();

  // Off again, with the password and a code, so the smoke's owner signs in as before.
  await page.getByRole("link", { name: "Settings" }).first().click();
  await card.getByRole("button", { name: "Turn off two-factor" }).click();
  await card.getByLabel("Password").fill(password);
  await card.getByLabel("Code from the app, or a backup code").fill(totpCode(secret));
  await card.getByRole("button", { name: "Turn off" }).click();
  await expect(card.getByRole("button", { name: "Turn on two-factor" })).toBeVisible();
});

test("Tidewise's creators, on the sample with creators: a deal proposed through /mcp, approved on Waiting on you, and Maya's page with her code waiting and her subscribers settled to her by her word", async ({
  page,
}) => {
  // The sample with Maya's and Luna's subscribers, through the one write path.
  await writeSample(testDatabaseUrl("e2e"), { creators: true });
  await signIn(page);
  const made = await page.request.post("/api/agents", {
    data: { name: "scout", title: "Scout", scopes: ["read", "creators", "propose"] },
  });
  expect(made.status()).toBe(201);
  const { key, address } = (await made.json()) as { key: string; address: string };

  // The agent, through the door: plain JSON-RPC calls with its key.
  let id = 0;
  const callDoor = async (name: string, args: Record<string, unknown>) => {
    id += 1;
    const response = await page.request.post(address, {
      headers: { authorization: `Bearer ${key}`, accept: "application/json, text/event-stream" },
      data: {
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name, arguments: { ...args, idempotencyKey: `smoke-creators-${id}` } },
      },
    });
    expect(response.status()).toBe(200);
    const reply = (await response.json()) as {
      result: { isError?: boolean; structuredContent: Record<string, { id: string }> };
    };
    expect(reply.result.isError ?? false, name).toBe(false);
    return reply.result.structuredContent;
  };
  const { creator } = await callDoor("creators.add", {
    project: "tidewise",
    name: "Maya",
    country: "us",
    email: "maya@example.com",
    emailSourceUrl: "https://linktr.ee/maya.sun",
    channels: [
      {
        platform: "tiktok",
        handle: "maya.sun",
        url: "https://tiktok.com/@maya.sun",
        measured: { followers: 41200, engagement: 0.058, audienceCountries: ["us"] },
      },
    ],
  });
  for (const stage of ["contacted", "replied", "agreed"]) {
    await callDoor("creators.move", { project: "tidewise", id: creator?.id, stage });
  }
  await callDoor("deals.propose", { project: "tidewise", creatorId: creator?.id });

  // The owner approves it on Waiting on you, seeing the numbers against the menu.
  await page.getByRole("link", { name: "Waiting on you" }).click();
  const waiting = page
    .getByRole("list", { name: "Waiting" })
    .getByRole("listitem", { name: "Maya: 50% for 12 months, free 1 month, no fee" });
  await expect(waiting).toContainText("From Scout");
  await expect(waiting.getByLabel("The deal against the menu")).toContainText("menu: 50%");
  await waiting.getByRole("button", { name: "Approve", exact: true }).click();
  const decided = page
    .getByRole("list", { name: "Decided" })
    .getByRole("listitem", { name: "Maya: 50% for 12 months, free 1 month, no fee" });
  await decided.getByRole("link", { name: "Maya's deal, on their page" }).click();

  // Her page: her code waiting for her signature, with no word yet: she chooses it.
  await expect(page.getByRole("heading", { name: /Maya/ })).not.toContainText("MAYA");
  const code = page.getByLabel("Code", { exact: true });
  await expect(code.getByText("Waiting", { exact: true })).toBeVisible();
  await expect(code).toContainText("The deal isn't signed yet.");
  // She chooses MAYA, as the portal keeps it (its own step is the portal's tests'), and the
  // sample's subscribers, who typed maya in the app, are settled to her by her word.
  const { db, close } = connect(testDatabaseUrl("e2e"));
  try {
    expect(await creators.chooseWord(db, String(creator?.id), "MAYA")).toMatchObject({
      word: "MAYA",
    });
  } finally {
    await close();
  }
  await expect(async () => {
    await page.reload();
    // Maya's three subscribers: 12 + 2 payments at $3.40, and one paid then refunded.
    await expect(page.getByLabel("Money")).toContainText("Earned$47.60", { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByLabel("Money")).toContainText("Redemptions3");
  await expect(page.getByRole("table", { name: "Earnings lines" }).getByRole("row")).toHaveCount(
    17,
  );
});

test("Tidewise's payouts, on the sample with creators: Maya invited to Mercury, a batch proposed and approved, and the Payouts page showing her payout sent by the fake Mercury, with her statement", async ({
  page,
}) => {
  // Builds on the creators step: Maya is active on Tidewise, her lines settled.
  await signIn(page);
  const queue = await openQueue(testDatabaseUrl("e2e"), "producer", "America/Chicago");
  try {
    const { project } = (await (await page.request.get("/api/projects/tidewise")).json()) as {
      project: { id: string };
    };
    const program = await page.request.patch("/api/projects/tidewise/creators/program", {
      data: { enabled: true },
    });
    expect(program.status()).toBe(200);

    // Mercury connected on Tidewise, in the sandbox, its check answered by the recordings.
    await page.goto("/projects/tidewise?project=tidewise");
    const card = page.getByRole("region", { name: "Mercury" });
    await card.getByLabel("Account id").fill(RECORDED_ACCOUNT);
    await card.getByLabel("API token").fill("secret-token:mercury_sandbox_smoke");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByText("Not checked", { exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Check", exact: true }).click();
    await expect(card.getByText("Connected", { exact: true })).toBeVisible();
    // Mercury is a service, not a source: it isn't among the imports.
    const imports = page.getByRole("list", { name: "Imports" });
    await expect(imports.getByRole("listitem")).toHaveCount(3);
    await expect(imports.getByRole("listitem", { name: "Mercury" })).toHaveCount(0);

    // Maya invited to Mercury: the worker makes the invite, and reads it back completed.
    await page.goto("/projects/tidewise/creators?project=tidewise");
    await page.getByRole("link", { name: "Maya" }).first().click();
    const payee = page.getByLabel("Payee");
    await expect(payee).toContainText("Not invited");
    await payee.getByRole("button", { name: "Invite to Mercury" }).click();
    await expect(async () => {
      await page.reload();
      await expect(page.getByLabel("Payee")).toContainText("Completed", { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByLabel("Payee")).toContainText("ACH, with a W-9");

    // Payday, asked for now: Piggy proposes the batch, and the owner approves it.
    await queue.sendPropose(project.id);
    await page.getByRole("link", { name: "Waiting on you" }).click();
    const waiting = page
      .getByRole("list", { name: "Waiting" })
      .getByRole("listitem", { name: /^Payouts for \d{4}-\d{2}: \$[\d,.]+ to 1 creator$/ });
    await expect(async () => {
      await page.reload();
      await expect(waiting).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(waiting).toContainText("From Piggy");
    await expect(waiting.getByRole("table", { name: "The batch's payouts" })).toContainText("Maya");
    await expect(waiting.getByLabel("The check")).toContainText("Too early to tell");
    await expect(waiting.getByLabel("The check")).toContainText(
      "a rough check of what the stores paid against what RevenueCat reported, not an audit",
    );
    await waiting.getByRole("button", { name: "Approve", exact: true }).click();
    const decided = page.getByRole("list", { name: "Decided" }).getByRole("listitem", {
      name: /^Payouts for /,
    });
    await expect(decided.getByText("Approved", { exact: true })).toBeVisible();

    // The worker sends it; the fifteen-minute read back, asked for now, finds it sent.
    await decided.getByRole("link", { name: "Tidewise's payouts" }).click();
    const payouts = page.getByRole("table", { name: /^Payouts for / });
    await expect(async () => {
      await page.reload();
      await expect(payouts).toContainText("Pending", { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await queue.sendTrack(project.id);
    await expect(async () => {
      await page.reload();
      await expect(payouts.getByRole("row", { name: /Maya/ })).toContainText("Sent", {
        timeout: 2_000,
      });
    }).toPass({ timeout: 30_000 });
    await expect(payouts.getByRole("row", { name: /Maya/ })).toContainText(/\d+ lines?: payments/);

    // Her statement, on her page.
    await payouts.getByRole("link", { name: "Maya" }).click();
    const statements = page.getByRole("table", { name: "Payouts and statements" });
    await expect(statements.getByRole("row")).toHaveCount(2);
    await expect(statements).toContainText("Sent");
  } finally {
    await queue.stop();
  }
});

test("Tidewise's outreach: the mailbox connected and checked on its recordings, a pitch through /mcp waiting on the owner, approved and queued for the creator's window on the Outreach page, and an unsubscribe through /u/:token's button suppressing it", async ({
  page,
}) => {
  await signIn(page);

  // The owner connects the mailbox; with PIGGY_FETCH=fixtures, its check answers from the connector's recordings.
  const saved = await page.request.put("/api/projects/tidewise/connections/gmail", {
    data: {
      settings: {
        address: "outreach@example.com",
        displayName: "Tidewise (AI assistant)",
        signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
        payer: "Example Co.",
        postalAddress: "PO Box 100, Austin, TX 78701",
      },
      secret: {
        clientId: "1234-smoke.apps.googleusercontent.com",
        clientSecret: "GOCSPX-smoke",
        refreshToken: "1//0g-smoke",
      },
    },
  });
  expect(saved.status()).toBe(200);
  const checked = await page.request.post("/api/projects/tidewise/connections/gmail/check");
  expect(((await checked.json()) as { connection: { status: string } }).connection.status).toBe(
    "ok",
  );

  // The window shut for this hour in Chicago, so the pitch waits for it and the worker leaves it be.
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  const from = hour <= 21 ? hour + 2 : hour - 3;
  const shut = await page.request.patch("/api/projects/tidewise/creators/program", {
    data: {
      outreachWindow: {
        days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
        from,
        until: from + 1,
      },
    },
  });
  expect(shut.status()).toBe(200);

  const made = await page.request.post("/api/agents", {
    data: { name: "writer", title: "Writer", scopes: ["read", "creators", "outreach"] },
  });
  const { key, address } = (await made.json()) as { key: string; address: string };
  let id = 0;
  const callDoor = async (name: string, args: Record<string, unknown>) => {
    id += 1;
    const response = await page.request.post(address, {
      headers: { authorization: `Bearer ${key}`, accept: "application/json, text/event-stream" },
      data: {
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name, arguments: { ...args, idempotencyKey: `smoke-outreach-${id}` } },
      },
    });
    const reply = (await response.json()) as {
      result: {
        isError?: boolean;
        content: { text: string }[];
        structuredContent: Record<string, unknown>;
      };
    };
    expect(reply.result.isError ?? false, reply.result.content[0]?.text).toBe(false);
    return reply.result.structuredContent;
  };
  const { creator } = (await callDoor("creators.add", {
    project: "tidewise",
    name: "Sunny",
    country: "us",
    email: "sunny@example.com",
    emailSourceUrl: "https://linktr.ee/sunny",
    channels: [{ platform: "tiktok", handle: "sunny", url: "https://tiktok.com/@sunny" }],
  })) as { creator: { id: string } };
  const sent = await callDoor("outreach.send", {
    project: "tidewise",
    creatorId: creator.id,
    kind: "pitch",
    subject: "Your reapplying-sunscreen video",
    body: "Hi Sunny,\n\nYour video on reapplying sunscreen at the beach was clear and kind.",
  });
  // The program's first pitches wait on the owner.
  expect(sent).toMatchObject({ queued: null, proposal: { kind: "pitch", status: "waiting" } });
  await page.goto("/waiting");
  const pitch = page
    .getByRole("list", { name: "Waiting" })
    .getByRole("listitem", { name: "Pitch to Sunny: Your reapplying-sunscreen video" });
  await expect(pitch).toContainText("From Writer");
  await expect(pitch.getByRole("region", { name: "The pitch" })).toContainText(
    "Your video on reapplying sunscreen at the beach was clear and kind.",
  );
  await pitch.getByRole("button", { name: "Approve", exact: true }).click();
  await page
    .getByRole("list", { name: "Decided" })
    .getByRole("listitem", { name: "Pitch to Sunny: Your reapplying-sunscreen video" })
    .getByRole("link", { name: "Queued, on Tidewise's Outreach" })
    .click();

  // The Outreach page: the pitch queued, with when it goes in Sunny's time.
  const queued = page.getByRole("table", { name: "Queue" }).getByRole("row", { name: /Sunny/ });
  await expect(queued).toContainText("Pitch");
  await expect(queued).toContainText("in America/Chicago");
  await expect(page.getByLabel("Mailbox")).toContainText("outreach@example.com");

  // Its thread shows the message as it will go, unsubscribe link and all.
  await queued.getByRole("link", { name: "Your reapplying-sunscreen video" }).click();
  const message = page.getByRole("list", { name: "Messages" }).getByRole("listitem").first();
  await expect(message).toContainText("I'm Tidewise's AI assistant, not a person.");
  const link = /unsubscribe: (\S+)/.exec((await message.textContent()) ?? "")?.[1] ?? "";
  expect(link).toMatch(/\/u\/[\w-]{44}$/);

  // The link opens one page with one button, outside the console, and changes nothing yet.
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Unsubscribe from Tidewise?" })).toBeVisible();
  await page.goto("/projects/tidewise/outreach");
  await expect(
    page.getByRole("table", { name: "Queue" }).getByRole("row", { name: /Sunny/ }),
  ).toBeVisible();

  // The button: suppressed at once, and the pitch won't go.
  await page.goto(link);
  await page.getByRole("button", { name: "Unsubscribe" }).click();
  await expect(
    page.getByRole("heading", { name: "You won't hear from Tidewise again" }),
  ).toBeVisible();
  await page.goto("/projects/tidewise/outreach");
  await expect(page.getByRole("list", { name: "Suppressed by reason" })).toContainText(
    "Unsubscribed1",
  );
  await expect(page.getByText("Nothing waits.")).toBeVisible();
  await expect(
    page.getByRole("table", { name: "Threads" }).getByRole("row", { name: /Sunny/ }),
  ).toContainText("Closed");

  // Opened again, the link says so plainly, with no sign-in.
  const opened = await page.request.get(link);
  expect(await opened.text()).toContain("You won&#39;t hear from Tidewise again");
});

test("Maya's code page and her creators' home, on the sample with creators: as an iPhone she is sent to Apple's redeem screen with her word, as Android the Play link with her referrer; she signs in by a link sent through SES's recordings, signs the draft, and sees her money", async ({
  page,
  browser,
}) => {
  // Builds on the creators and payouts steps: Maya's deal is approved on Tidewise, her lines settled.
  const portal = Number(process.env.PIGGY_SMOKE_PORT ?? 4319) + 1;
  const go = `localhost:${portal}`;
  const creatorsHost = `127.0.0.1:${portal}`;
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.29.98";
  const ANDROID =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
  const { db, close } = connect(testDatabaseUrl("e2e"));
  try {
    await signIn(page);
    // Tidewise's two hosts, on the Mac's loopback; its package and agreement; its App Store id.
    const program = await page.request.patch("/api/projects/tidewise/creators/program", {
      data: {
        goHost: go,
        creatorsHost,
        androidPackage: "com.example.tidewise",
        agreementVersion: "v0",
      },
    });
    expect(program.status()).toBe(200);
    const { project } = (await (await page.request.get("/api/projects/tidewise")).json()) as {
      project: { id: string; context: Record<string, unknown> };
    };
    await page.request.patch("/api/projects/tidewise", {
      data: { context: { ...project.context, appStoreId: "6450000000" } },
    });
    // SES connected, its check answered by the recordings: the address is on the domain they
    // hold verified, kept as recorded (`connector-ses`'s RECORDED_DOMAIN), not the app's
    // own. AWS's own example key, from its documentation.
    expect(
      (
        await page.request.put("/api/projects/tidewise/connections/ses", {
          data: {
            settings: { from: "hello@example.com" },
            secret: {
              accessKeyId: "AKIAIOSFODNN7EXAMPLE",
              secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
            },
          },
        })
      ).status(),
    ).toBe(200);
    const checked = await page.request.post("/api/projects/tidewise/connections/ses/check");
    expect(((await checked.json()) as { connection: { status: string } }).connection.status).toBe(
      "ok",
    );

    // Maya's invitation, copied from her page.
    await page.goto("/projects/tidewise/creators?project=tidewise");
    await page.getByRole("link", { name: "Maya" }).first().click();
    const card = page.getByLabel("Invitation", { exact: true });
    await expect(card).toContainText("Not signed");
    const invitation = (await card.locator(".font-mono").textContent()) ?? "";
    expect(invitation).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${portal}/i/[\\w-]+$`));

    // On her phone: the invitation opens sign-in, and a link is emailed to the address on her record.
    const phone = await browser.newContext({ userAgent: IPHONE });
    const maya = await phone.newPage();
    await expect(async () => {
      await maya.goto(invitation);
      await expect(maya.getByRole("heading", { name: "Welcome, Maya" })).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 30_000 });
    await expect(maya.getByText("m•••@example.com")).toBeVisible();
    await expect(maya.locator("body")).not.toContainText(/piggy/i);
    await maya.getByRole("button", { name: "Email me a link" }).click();
    await expect(maya.getByRole("heading", { name: "Check your email" })).toBeVisible();
    // The link, read from the email the worker sent through SES (its recorded reply).
    let link = "";
    await expect(async () => {
      const sent = await emails.latestTo(db, "sign_in", "maya@example.com");
      expect(sent?.status).toBe("sent");
      link = /Sign in: (\S+)/.exec(sent?.textBody ?? "")?.[1] ?? "";
    }).toPass({ timeout: 30_000 });
    expect(link).toContain(`http://127.0.0.1:${portal}/auth/magic-link/verify?token=`);
    await maya.goto(link);

    // Signed in, she reads the draft (signable on the Mac for testing), ticks I agree and types her name.
    await expect(maya.getByRole("heading", { name: "Your agreement with Tidewise" })).toBeVisible();
    await expect(maya.getByText("This is a draft for a lawyer's review.").first()).toBeVisible();
    await expect(maya.locator(".agreement")).toContainText("Tidewise pays you 50%");
    await maya.getByLabel("I agree").check();
    await maya.getByLabel("Your full name").fill("Maya Sun");
    await maya.getByRole("button", { name: "Sign the agreement" }).click();
    // Her word is chosen already, so the code step is behind her: home.
    await expect(maya.getByRole("heading", { name: "Maya", exact: true })).toBeVisible();
    const money = maya.getByLabel("Your money");
    await expect(money).toContainText("Earned$47.60");
    await expect(money).toContainText("Redemptions3");
    await expect(maya.getByLabel("Statements")).toContainText("Sent");
    await expect(maya.getByLabel("Your code page")).toContainText(`localhost:${portal}/maya`);

    // The program's offer and her code inside it, as the worker leaves them once Apple answers.
    const [deal] = await creators.deals(db, [
      (
        (await (await page.request.get("/api/projects/tidewise/creators?stage=active")).json()) as {
          creators: { id: string; name: string }[];
        }
      ).creators.find((c) => c.name === "Maya")?.id ?? "",
    ]);
    expect(deal?.acceptedAt).not.toBeNull();
    const projectId = project.id;
    await codes.beginOffer(db, {
      projectId,
      product: "6740000001",
      freePeriod: "ONE_MONTH",
      referenceName: programOfferRules.referenceName,
    });
    await codes.advanceOffer(db, projectId, ["making", "failed"], {
      status: "active",
      appleOfferId: "oc-0001",
    });
    const [code] = await codes.ofDeals(db, [deal?.id ?? ""]);
    await codes.advance(db, code?.id ?? "", ["waiting", "making", "failed"], {
      status: "active",
      appleCodeId: "occ-0001",
    });

    // As an iPhone: one button, to Apple's redeem screen with her word (answered here, never reached).
    await maya.route("https://apps.apple.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>App Store</title>" }),
    );
    await maya.goto(`http://${go}/maya`);
    await expect(maya.getByRole("heading", { name: "1 month of Tidewise, free" })).toBeVisible();
    await expect(maya.getByLabel("The offer's terms")).toContainText(
      "An Apple Account is required.",
    );
    await expect(maya.locator(".code")).toHaveText("MAYA");
    await maya.getByRole("link", { name: "Redeem in the App Store" }).click();
    await expect(maya).toHaveURL(
      "https://apps.apple.com/redeem?ctx=offercodes&id=6450000000&code=MAYA",
    );
    await phone.close();

    // As Android: Google Play, with her in the install referrer.
    const android = await browser.newContext({ userAgent: ANDROID });
    const play = await android.newPage();
    await play.goto(`http://${go}/maya`);
    await expect(play.getByRole("link", { name: "Get it on Google Play" })).toHaveAttribute(
      "href",
      "https://play.google.com/store/apps/details?id=com.example.tidewise&referrer=creator%3DMAYA",
    );
    await expect(play.locator(".code")).toHaveText("MAYA");
    await android.close();
  } finally {
    await close();
  }
});
