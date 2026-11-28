import { randomUUID } from "node:crypto";
import { defaultProgram } from "@piggy/creators";
import {
  type Agent,
  agents,
  type Connection,
  connect,
  connections,
  creators,
  outreach,
  projects,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { windowOpen, zoneOf } from "@piggy/outreach";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { callDoorTool } from "./door/call.ts";
import type { Services } from "./services.ts";
import { testServices } from "./testing.ts";

let connection: Connection;
let services: Services;
let app: ReturnType<typeof createApp>;
let assistant: Agent;
let tidewiseId: string;
let mailboxId: string;

const request = async <T>(method: string, path: string, body?: unknown) => {
  const response = await app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as T };
};

let calls = 0;
const door = (name: string, args: Record<string, unknown>) => {
  calls += 1;
  return callDoorTool(services, assistant, name, { ...args, idempotencyKey: `k-${calls}` });
};
const doorOk = async <T>(name: string, args: Record<string, unknown>): Promise<T> => {
  const result = await door(name, args);
  if (!result.ok) throw new Error(`${name} refused: ${result.reason}`);
  return result.output as T;
};

const addCreator = async (name: string, values: Record<string, unknown> = {}) =>
  (
    await doorOk<{ creator: { id: string } }>("creators.add", {
      project: "tidewise",
      name,
      country: "us",
      email: `${name.toLowerCase()}@example.com`,
      emailSourceUrl: `https://linktr.ee/${name.toLowerCase()}`,
      channels: [
        { platform: "tiktok", handle: `${name}.sun`, url: `https://tiktok.com/@${name}.sun` },
      ],
      ...values,
    })
  ).creator.id;

interface Sent {
  message: { id: string; body: string; status: string; subject: string; kind: string };
  thread: { id: string };
  goesAt: string;
  zone: string;
}

const pitch = (creatorId: string) =>
  door("outreach.send", {
    project: "tidewise",
    creatorId,
    kind: "pitch",
    subject: "Your sunscreen video",
    body: "Hi!\n\nYour video on reapplying sunscreen was clear and kind.",
  });

/** What outreach.send answered: queued, or waiting on the owner. */
interface Answer {
  queued: Sent | null;
  proposal: { id: string; status: string; summary: string } | null;
}

const pitchOk = async (creatorId: string): Promise<Sent> => {
  const sent = await pitch(creatorId);
  if (!sent.ok) throw new Error(`pitch refused: ${sent.reason}`);
  const { queued } = sent.output as unknown as Answer;
  if (!queued) throw new Error("the pitch waits on the owner");
  return queued;
};

/** A queued message's unsubscribe link, read where Piggy keeps it: agents never see it. */
const linkOf = async (threadId: string) =>
  (await outreach.messagesOf(connection.db, threadId))[0]?.unsubscribeUrl ?? "";

beforeAll(async () => {
  connection = connect(await freshDatabase("api_outreach"));
  services = testServices(connection.db);
  app = createApp(services);
  tidewiseId = (
    await projects.create(connection.db, {
      slug: "tidewise",
      name: "Tidewise",
      hue: "amber",
      context: { countries: ["us", "au", "nz"], competitors: [], terms: [] },
    })
  ).id;
  await services.connections.save(tidewiseId, "gmail", {
    settings: {
      address: "outreach@tidewise-mail.test",
      displayName: "Tidewise (AI assistant)",
      signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
      payer: "Example Co.",
      postalAddress: "PO Box 100, Austin, TX 78701",
    },
    secret: { clientId: "c.apps.googleusercontent.com", clientSecret: "s", refreshToken: "r" },
  });
  mailboxId = (
    (await connections.record(connection.db, tidewiseId, "gmail", {
      status: "ok",
      error: null,
    })) as {
      id: string;
    }
  ).id;
  // A mailbox past its warm-up, so the day's cap doesn't stop the tests' own messages, and
  // no pitch left to review, so a pitch goes by the rules alone (reviews are tested below).
  await creators.updateProgram(connection.db, tidewiseId, ["us", "au", "nz"], {
    outreachRamp: [{ fromDay: 0, cap: 30 }],
    pitchReviews: 0,
  });
  assistant = await agents.create(connection.db, {
    name: "assistant",
    title: "Assistant",
    scopes: ["read", "creators", "outreach"],
    caps: {},
    projects: [],
    keyHash: "b".repeat(64),
    keyPrefix: "pig_test",
  });
});
afterAll(() => connection?.close());

describe("outreach.send", () => {
  it("queues a pitch for the recipient's window, Piggy's first line first and its footer last", async () => {
    const maya = await addCreator("Maya");
    const before = Date.now();
    const { message, thread, goesAt, zone } = await pitchOk(maya);
    expect(zone).toBe("America/Chicago");
    expect(new Date(goesAt).getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(windowOpen(new Date(goesAt), zoneOf("us"), defaultProgram([]).outreachWindow)).toBe(
      true,
    );
    expect(message).toMatchObject({
      status: "queued",
      kind: "pitch",
      subject: "Your sunscreen video",
    });
    const lines = message.body.split("\n");
    expect(lines[0]).toBe("I'm Tidewise's AI assistant, not a person.");
    expect(lines.slice(-5)).toEqual([
      "-- ",
      "Tidewise's assistant (AI), writing for Tidewise's founder",
      "A commercial message from Example Co.",
      "PO Box 100, Austin, TX 78701",
      // The agent reads "[unsubscribe link]"; the message keeps the link itself.
      "Reply STOP, or unsubscribe: [unsubscribe link]",
    ]);
    const link = await linkOf(thread.id);
    expect(link).toMatch(/^http:\/\/127\.0\.0\.1:4310\/u\/[\w-]{44}$/);
    expect((await outreach.messagesOf(connection.db, thread.id))[0]?.body).toContain(
      `unsubscribe: ${link}`,
    );
    // The creator stays a candidate until it goes.
    expect((await creators.get(connection.db, tidewiseId, maya))?.stage).toBe("candidate");
  });

  it("refuses with the first rule that fails, in its sentence", async () => {
    const hidden = await addCreator("Ava", { email: null, emailSourceUrl: null });
    expect(await pitch(hidden)).toEqual({
      ok: false,
      reason:
        "Ava has no published address: give their business email and the page it was published on (creators.update)",
    });
    const british = await addCreator("Ben", { country: "gb" });
    expect((await pitch(british)).ok).toBe(false);

    const cara = await addCreator("Cara");
    expect((await pitch(cara)).ok).toBe(true);
    expect(await pitch(cara)).toEqual({
      ok: false,
      reason: "a pitch goes once: this creator has a thread; follow up on it",
    });
    expect(
      await door("outreach.send", {
        project: "tidewise",
        creatorId: cara,
        kind: "follow_up",
        body: "Just checking in.",
      }),
    ).toMatchObject({ ok: false, reason: expect.stringMatching(/^a follow-up waits 4 days/) });

    const dan = await addCreator("Dan");
    expect(
      await door("outreach.send", {
        project: "tidewise",
        creatorId: dan,
        kind: "pitch",
        subject: "Hi",
        body: "See https://bit.ly/tidewise",
      }),
    ).toEqual({
      ok: false,
      reason:
        "a link that isn't allowed: https://bit.ly/tidewise; a message may link only to the program's sites (none) and its unsubscribe",
    });
  });

  it("refuses while the mailbox is paused, and the owner unpauses it on the console", async () => {
    await outreach.pause(connection.db, mailboxId, "A complaint.");
    const eve = await addCreator("Eve");
    expect(await pitch(eve)).toEqual({
      ok: false,
      reason: "the mailbox is paused after a complaint, until the owner unpauses it on Outreach",
    });
    const page = await request<{ mailbox: { paused: boolean; pausedReason: string } }>(
      "GET",
      "/api/projects/tidewise/outreach",
    );
    expect(page.body.mailbox).toMatchObject({ paused: true, pausedReason: "A complaint." });
    expect((await request("POST", "/api/projects/tidewise/outreach/unpause")).status).toBe(200);
    expect((await request("POST", "/api/projects/tidewise/outreach/unpause")).status).toBe(409);
    expect((await pitch(eve)).ok).toBe(true);
  });
});

describe("unsubscribe, /u/:token", () => {
  it("GET shows one Unsubscribe button and changes nothing; one click (POST) suppresses at once: the waiting message fails, the creator opts out, and the next send is refused", async () => {
    const gil = await addCreator("Gil");
    const { thread } = await pitchOk(gil);
    const path = new URL(await linkOf(thread.id)).pathname;

    // A mail scanner opening the link unsubscribes no one.
    const opened = await app.request(path);
    expect(opened.status).toBe(200);
    const asked = await opened.text();
    expect(asked).toContain("<h1>Unsubscribe from Tidewise?</h1>");
    expect(asked).toContain(
      '<form method="post"><button type="submit">Unsubscribe</button></form>',
    );
    expect(await outreach.isSuppressed(connection.db, tidewiseId, "gil@example.com")).toBe(false);
    expect((await outreach.messagesOf(connection.db, thread.id))[0]?.status).toBe("queued");

    const clicked = await app.request(path, { method: "POST", body: "List-Unsubscribe=One-Click" });
    expect(clicked.status).toBe(200);
    expect(await outreach.isSuppressed(connection.db, tidewiseId, "gil@example.com")).toBe(true);
    expect((await outreach.messagesOf(connection.db, thread.id))[0]).toMatchObject({
      status: "failed",
      error: "Not sent: the address was suppressed (unsubscribed).",
    });
    expect((await creators.get(connection.db, tidewiseId, gil))?.stage).toBe("opted_out");

    expect(
      await door("outreach.send", {
        project: "tidewise",
        creatorId: gil,
        kind: "follow_up",
        body: "One more thing.",
      }),
    ).toEqual({
      ok: false,
      reason: "the address is on the suppression list: it never hears from Piggy again",
    });

    expect(await clicked.text()).toContain("<h1>You won&#39;t hear from Tidewise again</h1>");
    // The link keeps working: opened again, it says so, and a second click suppresses nothing more.
    expect(await (await app.request(path)).text()).toContain(
      "<h1>You won&#39;t hear from Tidewise again</h1>",
    );
    expect((await app.request(path, { method: "POST" })).status).toBe(200);
    expect(await outreach.suppressionCounts(connection.db, tidewiseId)).toEqual([
      { reason: "unsubscribed", count: 1 },
    ]);
  });

  it("refuses a link Piggy didn't make, or one changed", async () => {
    expect((await app.request("/u/not-a-token", { method: "POST" })).status).toBe(404);
    const forged = services.references.sign(`${randomUUID()}/unsubscribe`, randomUUID());
    expect((await app.request(`/u/${forged}`)).status).toBe(404);
  });
});

describe("a reply, sorted", () => {
  /** A pitch, sent, and the creator's reply to it received. */
  const replied = async (name: string) => {
    const id = await addCreator(name);
    const { message, thread } = await pitchOk(id);
    await outreach.markSent(connection.db, message.id, {
      gmailMessageId: `g-${name}`,
      gmailThreadId: `t-${name}`,
      at: new Date(),
    });
    await creators.move(connection.db, id, "candidate", "contacted");
    await creators.move(connection.db, id, "contacted", "replied");
    const reply = await outreach.receive(connection.db, {
      threadId: thread.id,
      gmailMessageId: `r-${name}`,
      rfc822MessageId: `<r-${name}@mail.example.com>`,
      subject: "Re: Your sunscreen video",
      body: "Sounds good. What's the share?",
      receivedAt: new Date(),
    });
    return { id, thread, reply: reply as { id: string } };
  };

  it("as not interested: suppressed for good, and the creator declined", async () => {
    const { id, reply } = await replied("Hana");
    const sorted = await doorOk<{ creator: { stage: string }; message: { class: string } }>(
      "outreach.classify",
      { project: "tidewise", messageId: reply.id, class: "not_interested" },
    );
    expect(sorted).toMatchObject({
      creator: { stage: "declined" },
      message: { class: "not_interested" },
    });
    expect(await outreach.isSuppressed(connection.db, tidewiseId, "hana@example.com")).toBe(true);
    expect((await creators.get(connection.db, tidewiseId, id))?.stage).toBe("declined");
  });

  it("as interested: Agreed only when the agent says they agreed", async () => {
    const { id, reply, thread } = await replied("Iris");
    expect(
      await doorOk("outreach.classify", {
        project: "tidewise",
        messageId: reply.id,
        class: "interested",
      }),
    ).toMatchObject({ creator: { stage: "replied" } });
    expect(
      await doorOk("outreach.classify", {
        project: "tidewise",
        messageId: reply.id,
        class: "interested",
        agreed: true,
      }),
    ).toMatchObject({ creator: { stage: "agreed" } });
    expect((await creators.get(connection.db, tidewiseId, id))?.stage).toBe("agreed");

    // The agent reads the thread, and replies on it.
    const read = await doorOk<{ messages: { direction: string }[] }>("outreach.thread", {
      project: "tidewise",
      id: thread.id,
    });
    expect(read.messages.map((m) => m.direction)).toEqual(["out", "in"]);
    const answered = await doorOk<Answer>("outreach.send", {
      project: "tidewise",
      creatorId: id,
      kind: "reply",
      body: "Half of what your people pay in their first year.",
    });
    expect(answered.queued?.message.subject).toBe("Re: Your sunscreen video");
  });
});

describe("the Outreach page", () => {
  it("shows today against the cap, the queue, the threads, and the suppressions as hashes, never an address", async () => {
    const page = await request<{
      today: { sends: number; cap: number; rampDay: number };
      queue: { creator: { name: string }; scheduledFor: string; zone: string }[];
      threads: { creator: { name: string }; status: string; last: { direction: string } }[];
      suppressions: {
        counts: { reason: string; count: number }[];
        hashes: { addressHash: string }[];
      };
    }>("GET", "/api/projects/tidewise/outreach");
    expect(page.status).toBe(200);
    expect(page.body.today).toMatchObject({ cap: 30, rampDay: 0 });
    expect(page.body.queue.map((row) => row.creator.name)).toContain("Maya");
    expect(page.body.threads[0]).toMatchObject({ last: { direction: "out" } });
    expect(page.body.suppressions.counts).toEqual([
      { reason: "unsubscribed", count: 1 },
      { reason: "not_interested", count: 1 },
    ]);
    expect(page.body.suppressions.hashes[0]?.addressHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(page.body.suppressions)).not.toContain("@");

    const maya = (await creators.list(connection.db, tidewiseId)).find((c) => c.name === "Maya");
    const thread = (
      await request<{ threads: { id: string; subject: string }[] }>(
        "GET",
        `/api/projects/tidewise/creators/${maya?.id}`,
      )
    ).body.threads[0];
    expect(thread?.subject).toBe("Your sunscreen video");
    const opened = await request<{ messages: unknown[] }>(
      "GET",
      `/api/projects/tidewise/outreach/threads/${thread?.id}`,
    );
    expect(opened.body.messages).toHaveLength(1);
  });
});

describe("pitch reviews", () => {
  it("make a pitch a proposal while some are left; approving queues it as the rules would and counts down; declining sends the owner's note back; a follow-up never waits", async () => {
    await creators.updateProgram(connection.db, tidewiseId, ["us", "au", "nz"], {
      pitchReviews: 2,
    });
    const kim = await addCreator("Kim");
    const waits = await pitch(kim);
    if (!waits.ok) throw new Error(waits.reason);
    const { queued, proposal } = waits.output as unknown as Answer;
    expect(queued).toBeNull();
    expect(proposal).toMatchObject({
      status: "waiting",
      summary: "Pitch to Kim: Your sunscreen video",
    });
    // Nothing is queued, and a second pitch to Kim while one waits is refused.
    expect(await outreach.latestThread(connection.db, kim)).toBeUndefined();
    expect(await pitch(kim)).toEqual({
      ok: false,
      reason: "a pitch to Kim already waits on the owner",
    });
    // A pitch the rules refuse never becomes a proposal.
    const hidden = await addCreator("Lou", { email: null, emailSourceUrl: null });
    expect((await pitch(hidden)).ok).toBe(false);

    const approved = await request<{ proposal: { status: string; ref: string } }>(
      "POST",
      `/api/proposals/${proposal?.id}/approve`,
      { note: "Good." },
    );
    expect(approved.body.proposal.status).toBe("approved");
    const thread = await outreach.latestThread(connection.db, kim);
    const [message] = await outreach.messagesOf(connection.db, thread?.id ?? "");
    expect(message).toMatchObject({
      id: approved.body.proposal.ref,
      kind: "pitch",
      status: "queued",
      subject: "Your sunscreen video",
    });
    expect(message?.body.split("\n")[0]).toBe("I'm Tidewise's AI assistant, not a person.");
    expect(message?.unsubscribeUrl).toMatch(/\/u\/[\w-]{44}$/);
    expect((await creators.program(connection.db, tidewiseId, [])).pitchReviews).toBe(1);

    // The owner declines the next: their note reaches the agent through proposals.get.
    const ned = await addCreator("Ned");
    const next = await pitch(ned);
    if (!next.ok) throw new Error(next.reason);
    const nextId = (next.output as unknown as Answer).proposal?.id;
    expect(
      (await request("POST", `/api/proposals/${nextId}/decline`, { note: "Too salesy." })).status,
    ).toBe(200);
    const read = await callDoorTool(
      services,
      { ...assistant, scopes: [...assistant.scopes, "propose"] },
      "proposals.get",
      { id: nextId },
    );
    expect(read).toMatchObject({
      ok: true,
      output: { proposal: { status: "declined", note: "Too salesy." } },
    });
    expect(await outreach.latestThread(connection.db, ned)).toBeUndefined();
    expect((await creators.program(connection.db, tidewiseId, [])).pitchReviews).toBe(1);

    // A follow-up on Kim's thread goes straight to the rules: here, it must wait its days.
    expect(
      await door("outreach.send", {
        project: "tidewise",
        creatorId: kim,
        kind: "follow_up",
        body: "Hi again.",
      }),
    ).toMatchObject({ ok: false, reason: expect.stringMatching(/^a follow-up waits 4 days/) });
    await creators.updateProgram(connection.db, tidewiseId, ["us", "au", "nz"], {
      pitchReviews: 0,
    });
  });

  it("leave an approval waiting, with the rule's sentence, when the rules refuse the pitch today", async () => {
    await creators.updateProgram(connection.db, tidewiseId, ["us", "au", "nz"], {
      pitchReviews: 1,
    });
    const ola = await addCreator("Ola");
    const waits = await pitch(ola);
    if (!waits.ok) throw new Error(waits.reason);
    const id = (waits.output as unknown as Answer).proposal?.id;
    await outreach.pause(connection.db, mailboxId, "A complaint.");
    const refused = await request<{ reason: string }>("POST", `/api/proposals/${id}/approve`, {});
    expect(refused).toEqual({
      status: 400,
      body: {
        error: "invalid",
        reason: "the mailbox is paused after a complaint, until the owner unpauses it on Outreach",
      },
    });
    await outreach.unpause(connection.db, mailboxId);
    const approved = await request<{ proposal: { status: string } }>(
      "POST",
      `/api/proposals/${id}/approve`,
      {},
    );
    expect(approved.body.proposal.status).toBe("approved");
    expect((await creators.program(connection.db, tidewiseId, [])).pitchReviews).toBe(0);
  });
});
