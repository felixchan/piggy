import type { NewChange, NewExperiment } from "@piggy/core";
import { changes, connect, links, listings, projects } from "@piggy/db";
import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { testDatabaseOf } from "@piggy/db/testing";
import type { SampleLift } from "@piggy/ledger-sample";
import { writeSample } from "@piggy/ledger-sample/write";
import type { LinkChannel } from "@piggy/links";
import { campaignToken } from "@piggy/links";

/**
 * Before the pictures of Tidewise, on a look database already migrated,
 * seeded and given the test owner:
 * - the sample ledger, with the store's counts for three campaign tokens,
 *   and three links that carry those tokens, so the Numbers page's
 *   campaigns and the Links page both show rows;
 * - two made-up changes that moved the store (the sample's `lifts`), a
 *   price and a post that didn't, and a listing version marked live today,
 *   each question asked of them, so the Changes page shows a result of
 *   each verdict and the Numbers chart its marks.
 *
 * A test database only. Run again, it writes the same ledger and makes no
 * second link, change or question.
 *
 * `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-setup.ts`
 */
loadLocalEnv();
const url = requireEnv("DATABASE_URL");
testDatabaseOf(url, "set up the pictures in");

const tidewiseLinks: { channel: LinkChannel; name: string }[] = [
  { channel: "city-page", name: "Sydney" },
  { channel: "video", name: "UV myth 1" },
  { channel: "site", name: "Download button" },
];
const tokens = tidewiseLinks.map(({ channel, name }) => campaignToken(channel, name, []));

/** What the store did after each change: picked up two days on, as `settle` assumes. */
const lifts: SampleLift[] = [
  { from: "2026-08-19", step: "downloads", by: 1.2 },
  { from: "2026-09-16", step: "page_views", by: 0.85 },
];

/** Tidewise's changes, each with the question asked of it, if any. */
const tidewiseChanges: { change: NewChange; question?: NewExperiment }[] = [
  {
    change: {
      day: "2026-08-17",
      kind: "listing",
      title: "New screenshots: the tide chart first",
      note: "",
    },
    question: {
      question: "Do the new screenshots turn more page views into downloads?",
      rate: "downloads",
      days: 14,
      settle: 2,
      filter: null,
    },
  },
  {
    change: { day: "2026-08-24", kind: "post", title: "Video: why the tide runs late", note: "" },
  },
  {
    change: {
      day: "2026-09-14",
      kind: "release",
      title: "Version 2.0, with a new icon",
      note: "",
    },
    question: {
      question: "Does the new icon turn as many impressions into page views?",
      rate: "page_views",
      days: 14,
      settle: 2,
      filter: null,
    },
  },
  {
    change: {
      day: "2026-10-01",
      kind: "price",
      title: "Annual plan from $39.99 to $34.99",
      note: "",
    },
    question: {
      question: "Does the cheaper annual plan turn more trials into paid?",
      rate: "paid",
      days: 14,
      settle: 2,
      filter: null,
    },
  },
];

const { projectId } = await writeSample(url, { campaigns: tokens, lifts });
const { db, close } = connect(url);
try {
  const project = await projects.byId(db, projectId);
  if (!project) throw new Error("the sample's project is missing");
  const existing = new Set((await links.list(db, projectId)).map((link) => link.campaign));
  for (const [index, link] of tidewiseLinks.entries()) {
    const token = tokens[index] as string;
    if (existing.has(token)) continue;
    await links.create(db, { projectId, ...link, note: "" }, () => token);
  }

  const made = new Set((await changes.list(db, projectId)).map((c) => `${c.day} ${c.title}`));
  for (const { change, question } of tidewiseChanges) {
    if (made.has(`${change.day} ${change.title}`)) continue;
    const recorded = await changes.create(db, projectId, change);
    if (question) await changes.addExperiment(db, projectId, recorded.id, question);
  }

  // A listing version marked live today: Piggy records the change, and its after side waits.
  if (!(await listings.get(db, projectId, "en-US"))) {
    const listing = await listings.create(db, { projectId, locale: "en-US", countries: ["us"] });
    const version = await listings.addVersion(db, listing.id, {
      fields: { name: "Tidewise: Tide Times", subtitle: "Tides, swell and sun" },
      note: "the new subtitle",
    });
    await listings.setState(db, listing.id, version.id, "live");
    const [live] = (await changes.list(db, projectId)).filter((c) => c.ref === version.id);
    if (live) {
      await changes.addExperiment(db, projectId, live.id, {
        question: "Does the new subtitle turn more page views into downloads?",
        rate: "downloads",
        days: 14,
        settle: 2,
        filter: null,
      });
    }
  }
  console.log(
    `${project.slug}: the sample ledger, links ${tokens.join(", ")}, and ${(await changes.list(db, projectId)).length} changes`,
  );
} finally {
  await close();
}
