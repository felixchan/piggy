import { createHash, randomBytes, randomUUID } from "node:crypto";
import { pitchProposal } from "@piggy/api/proposals";
import { agents, connect, connections, creators, outreach, projects, proposals } from "@piggy/db";
import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { testDatabaseOf } from "@piggy/db/testing";
import type { PitchPayload } from "@piggy/outreach";
import { composeBody, messageIdFor, nextWindow, zoneOf } from "@piggy/outreach";
import { keyringFromEnv, signReference } from "@piggy/secrets";

/**
 * Before the outreach pictures, on a look database already migrated,
 * seeded and given the test owner:
 * - Tidewise's mailbox, its connection recorded ok (its secret a stand-in: the
 *   look app sends nothing);
 * - six creators: Maya, who replied; Noor, a follow-up queued; Luna and
 *   Kai, pitches queued for their own mornings; Iris, unsubscribed; a
 *   bounce, Theo; and Ada, whose pitch from Assistant waits on the owner.
 *
 * A test database only. Run again, it makes nothing twice. It prints
 * Maya's thread, for `PIGGY_PICTURES_THREAD`; Luna's unsubscribe path, for
 * `PIGGY_PICTURES_UNSUBSCRIBE` (the page with its button); and Iris's, for
 * `PIGGY_PICTURES_UNSUBSCRIBED` (the page once it is done).
 *
 * `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-outreach.ts`
 */
loadLocalEnv();
const url = requireEnv("DATABASE_URL");
testDatabaseOf(url, "set up the outreach pictures in");
const pagesUrl = requireEnv("BETTER_AUTH_URL");
const keyring = keyringFromEnv();

const DAY_MS = 86_400_000;
const ADDRESS = "owner@example.com";
const sender = {
  projectName: "Tidewise",
  payer: "Example Co.",
  signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
  postalAddress: "PO Box 100, Austin, TX 78701",
};

const { db, close } = connect(url);
try {
  const tidewise = await projects.bySlug(db, "tidewise");
  if (!tidewise) throw new Error("seed the look database first: no Tidewise");
  const program = await creators.program(db, tidewise.id, tidewise.context.countries);
  await connections.save(db, {
    projectId: tidewise.id,
    kind: "gmail",
    settings: { ...sender, address: ADDRESS, displayName: "Tidewise (AI assistant)" },
    secret: { ciphertext: "a stand-in: the look app never sends", version: 1 },
  });
  const mailbox = await connections.record(db, tidewise.id, "gmail", { status: "ok", error: null });
  if (!mailbox) throw new Error("no mailbox");
  const existing = await creators.list(db, tidewise.id);

  /** A creator with a published address, once. */
  const add = async (name: string, country: string) => {
    const found = existing.find((creator) => creator.name === name);
    if (found) return { creator: found, made: false };
    const handle = name.toLowerCase();
    const creator = await creators.create(db, {
      projectId: tidewise.id,
      name,
      country,
      email: `${handle}@example.com`,
      emailSourceUrl: `https://linktr.ee/${handle}`,
      foundBy: null,
      channels: [{ platform: "tiktok", handle, url: `https://www.tiktok.com/@${handle}` }],
    });
    return { creator, made: true };
  };

  /** A message as the outbox queues one: composed, its unsubscribe signed. */
  const write = async (
    on: Parameters<typeof outreach.queue>[1],
    kind: "pitch" | "follow_up",
    text: string,
    scheduledFor: Date,
  ) => {
    const id = randomUUID();
    const unsubscribeUrl = new URL(
      `/u/${signReference(keyring, `${tidewise.id}/unsubscribe`, id)}`,
      pagesUrl,
    ).toString();
    const composed = composeBody(sender, { text, unsubscribeUrl, linkHosts: [] });
    if (!composed.ok) throw new Error(composed.refused);
    const subject = "thread" in on ? `Re: ${on.thread.subject}` : on.open.subject;
    return outreach.queue(db, on, {
      id,
      kind,
      author: "agent",
      agentId: null,
      subject,
      body: composed.body,
      scheduledFor,
      rfc822MessageId: messageIdFor(id, ADDRESS),
      unsubscribeUrl,
    });
  };

  const opened = (creator: Awaited<ReturnType<typeof add>>["creator"], subject: string) => ({
    open: {
      projectId: tidewise.id,
      creatorId: creator.id,
      connectionId: mailbox.id,
      address: creator.email as string,
      subject,
    },
  });
  const now = new Date();
  const pitch = (name: string) =>
    `Hi ${name},\n\nYour video on reapplying sunscreen at the beach was clear, and it fits what Tidewise does: it tells people when the UV is high where they are.\n\nTidewise is an iPhone and Android app, "UV Index for Aging". We'd like to offer your audience a free first month, and you a share of what they pay in their first year.\n\nIf it sounds interesting, just reply.`;
  const sent = async (
    creator: Awaited<ReturnType<typeof add>>["creator"],
    daysAgo: number,
    subject: string,
  ) => {
    const at = new Date(now.getTime() - daysAgo * DAY_MS);
    const queued = await write(opened(creator, subject), "pitch", pitch(creator.name), at);
    await outreach.markSent(db, queued.message.id, {
      gmailMessageId: `g-${queued.message.id}`,
      gmailThreadId: `t-${queued.message.id}`,
      at,
    });
    await creators.move(db, creator.id, "candidate", "contacted");
    return queued;
  };

  let thread = "";
  let unsubscribe = "";

  const maya = await add("Maya", "us");
  if (maya.made) {
    const { thread: mayaThread } = await sent(maya.creator, 3, "Your sunscreen-at-the-beach video");
    await outreach.receive(db, {
      threadId: mayaThread.id,
      gmailMessageId: "g-maya-reply",
      rfc822MessageId: "<maya-reply@mail.example.com>",
      subject: "Re: Your sunscreen-at-the-beach video",
      body: "Hi! Thanks, that's kind. I'd be up for trying it. How does the share work, and is there a code for my followers?\n\nMaya\n\nOn Fri, Tidewise wrote:\n> I'm Tidewise's AI assistant, not a person.",
      receivedAt: new Date(now.getTime() - 2 * DAY_MS),
    });
    await creators.move(db, maya.creator.id, "contacted", "replied");
  }
  const noor = await add("Noor", "nz");
  if (noor.made) {
    const { thread: noorThread } = await sent(noor.creator, 5, "Your sun-safety series");
    await write(
      { thread: noorThread },
      "follow_up",
      "Hi Noor,\n\nJust following up on my note about Tidewise: no pressure at all. Reply if you'd like to hear more.",
      nextWindow(now, zoneOf("nz"), program.outreachWindow),
    );
  }
  for (const [name, country] of [
    ["Luna", "au"],
    ["Kai", "us"],
  ] as const) {
    const made = await add(name, country);
    if (made.made) {
      await write(
        opened(made.creator, "Your UV-index video"),
        "pitch",
        pitch(name),
        nextWindow(new Date(now.getTime() + DAY_MS), zoneOf(country), program.outreachWindow),
      );
    }
  }
  const iris = await add("Iris", "au");
  const irisSent = iris.made ? await sent(iris.creator, 4, "Your skincare routine video") : null;
  if (irisSent) {
    await outreach.suppress(db, {
      projectId: tidewise.id,
      address: iris.creator.email as string,
      reason: "unsubscribed",
      messageId: irisSent.message.id,
      connectionId: mailbox.id,
    });
  }
  const theo = await add("Theo", "us");
  if (theo.made) {
    const bounced = await sent(theo.creator, 6, "Your hiking video");
    await outreach.suppress(db, {
      projectId: tidewise.id,
      address: theo.creator.email as string,
      reason: "bounced",
      messageId: bounced.message.id,
      connectionId: mailbox.id,
    });
  }

  const ada = await add("Ada", "au");
  if (ada.made) {
    const key = `pig_${randomBytes(32).toString("base64url")}`;
    const assistant =
      (await agents.byName(db, "assistant")) ??
      (await agents.create(db, {
        name: "assistant",
        title: "Assistant",
        scopes: ["read", "creators", "outreach"],
        caps: {},
        projects: [],
        keyHash: createHash("sha256").update(key).digest("hex"),
        keyPrefix: key.slice(0, 8),
      }));
    const payload: PitchPayload = {
      creatorId: ada.creator.id,
      creatorName: "Ada",
      subject: "Your beach-day sunscreen video",
      body: pitch("Ada"),
    };
    await proposals.create(db, {
      projectId: tidewise.id,
      kind: pitchProposal.kind,
      payload,
      summary: pitchProposal.summary(payload, { currency: "USD" }),
      proposedBy: assistant.id,
      expiresAt: new Date(now.getTime() + 14 * DAY_MS),
    });
  }

  let unsubscribed = "";
  const pathOf = async (threadId: string) => {
    const [first] = await outreach.messagesOf(db, threadId);
    return first?.unsubscribeUrl ? new URL(first.unsubscribeUrl).pathname : "";
  };
  for (const row of await outreach.threads(db, { projectId: tidewise.id })) {
    if (row.creator.name === "Maya") thread = row.thread.id;
    if (row.creator.name === "Luna") unsubscribe = await pathOf(row.thread.id);
    if (row.creator.name === "Iris") unsubscribed = await pathOf(row.thread.id);
  }
  console.log(`PIGGY_PICTURES_THREAD=${thread}`);
  console.log(`PIGGY_PICTURES_UNSUBSCRIBE=${unsubscribe}`);
  console.log(`PIGGY_PICTURES_UNSUBSCRIBED=${unsubscribed}`);
} finally {
  await close();
}
