import { randomUUID } from "node:crypto";
import { GmailSecret, GmailSettings, mailboxOf } from "@piggy/connector-gmail";
import {
  type Connection,
  connect,
  connections,
  creators,
  outreach,
  projects,
  tasks,
} from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { composeBody, messageIdFor, nextWindow, zoneOf } from "@piggy/outreach";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runRules } from "./creators/rules.ts";
import { fakeGmail, messagePart, plainPart } from "./outreach/fake-gmail.ts";
import type { MailboxFor } from "./outreach/mailbox.ts";
import { readMailboxes } from "./outreach/read.ts";
import { sendDue } from "./outreach/send.ts";

const DAY_MS = 86_400_000;
/** Monday 2 November 2026, 10:00 in Chicago: inside a US creator's window. */
const MONDAY = new Date("2026-11-02T16:00:00Z");
const ADDRESS = "outreach@tidewise-mail.test";

const settings = GmailSettings.parse({
  address: ADDRESS,
  displayName: "Tidewise (AI assistant)",
  signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
  payer: "Example Co.",
  postalAddress: "PO Box 100, Austin, TX 78701",
});
const secret = GmailSecret.parse({
  clientId: "1234-abc.apps.googleusercontent.com",
  clientSecret: "GOCSPX-test",
  refreshToken: "1//0g-test",
});

let connection: Connection;

beforeAll(async () => {
  connection = connect(await freshDatabase("worker_outreach"));
});
afterAll(() => connection?.close());

/** A project with the program on and its mailbox checked ok, its Gmail a fake. */
const mailboxReady = async (slug: string) => {
  const { db } = connection;
  const project = await projects.create(db, {
    slug,
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us", "au", "nz"], competitors: [], terms: [] },
  });
  await creators.updateProgram(db, project.id, project.context.countries, { enabled: true });
  const saved = await connections.save(db, {
    projectId: project.id,
    kind: "gmail",
    settings,
    secret: { ciphertext: "sealed", version: 1 },
  });
  await connections.record(db, project.id, "gmail", { status: "ok", error: null });
  const gmail = fakeGmail(ADDRESS);
  const mailboxFor: MailboxFor = async (_, signal) => ({
    mailbox: mailboxOf({ secret, fetch: gmail.fetch, signal }),
    settings,
  });
  return { project, connectionId: saved.id, gmail, mailboxFor };
};

const addCreator = async (projectId: string, name: string, country = "us") =>
  creators.create(connection.db, {
    projectId,
    name,
    country,
    email: `${name.toLowerCase()}@example.com`,
    emailSourceUrl: `https://linktr.ee/${name.toLowerCase()}`,
    foundBy: null,
    channels: [
      { platform: "tiktok", handle: `${name}.sun`, url: `https://tiktok.com/@${name}.sun` },
    ],
  });

/** A pitch queued as the api queues one: composed, for the window, its unsubscribe signed. */
const queuePitch = async (
  ready: Awaited<ReturnType<typeof mailboxReady>>,
  creator: Awaited<ReturnType<typeof addCreator>>,
  scheduledFor: Date,
) => {
  const id = randomUUID();
  const composed = composeBody(
    { projectName: "Tidewise", ...settings },
    {
      text: "Hi!\n\nYour sunscreen video was good.",
      unsubscribeUrl: `https://k.test/u/${id}`,
      linkHosts: [],
    },
  );
  if (!composed.ok) throw new Error(composed.refused);
  return outreach.queue(
    connection.db,
    {
      open: {
        projectId: ready.project.id,
        creatorId: creator.id,
        connectionId: ready.connectionId,
        address: creator.email as string,
        subject: "Your sunscreen video",
      },
    },
    {
      id,
      kind: "pitch",
      author: "agent",
      agentId: null,
      subject: "Your sunscreen video",
      body: composed.body,
      scheduledFor,
      rfc822MessageId: messageIdFor(id, ADDRESS),
      unsubscribeUrl: `https://k.test/u/${id}`,
    },
  );
};

const silent = () => {};

describe("the outbox's send, each minute", () => {
  it("waits for the window, then sends through Gmail with Piggy's headers, keeps Gmail's ids, and moves the creator to Contacted", async () => {
    const ready = await mailboxReady("send");
    const maya = await addCreator(ready.project.id, "Maya");
    const program = await creators.program(connection.db, ready.project.id, []);
    // Written on Saturday: it waits for Monday 9:00 in Chicago.
    const saturday = new Date("2026-10-31T18:00:00Z");
    const goesAt = nextWindow(saturday, zoneOf("us"), program.outreachWindow);
    expect(goesAt).toEqual(new Date("2026-11-02T15:00:00Z"));
    const { message, thread } = await queuePitch(ready, maya, goesAt);

    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => saturday,
    })();
    expect(ready.gmail.sent).toHaveLength(0);

    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => MONDAY,
    })();
    expect(ready.gmail.sent).toHaveLength(1);
    const [raw] = ready.gmail.sent;
    expect(raw?.threadId).toBeUndefined();
    expect(raw?.text).toContain(
      'From: "Tidewise (AI assistant)" <outreach@tidewise-mail.test>\r\n',
    );
    expect(raw?.text).toContain("To: maya@example.com\r\n");
    expect(raw?.text).toContain(`Message-ID: ${message.rfc822MessageId}\r\n`);
    expect(raw?.text).toContain(
      `List-Unsubscribe: <https://k.test/u/${message.id}>, <mailto:outreach@tidewise-mail.test?subject=unsubscribe>\r\n`,
    );
    expect(raw?.text).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click\r\n");
    expect(raw?.text).not.toContain("In-Reply-To");

    const [sent] = await outreach.messagesOf(connection.db, thread.id);
    expect(sent).toMatchObject({ status: "sent", gmailMessageId: "sent1", sentAt: MONDAY });
    expect(
      (await outreach.threadOf(connection.db, ready.project.id, thread.id))?.gmailThreadId,
    ).toBe("thread1");
    expect((await creators.get(connection.db, ready.project.id, maya.id))?.stage).toBe("contacted");
  });

  it("sends one message a mailbox a minute, and fails a refused one with Google's words, never retrying it", async () => {
    const ready = await mailboxReady("pace");
    const ava = await queuePitch(ready, await addCreator(ready.project.id, "Ava"), MONDAY);
    const ben = await queuePitch(ready, await addCreator(ready.project.id, "Ben"), MONDAY);
    ready.gmail.refuseNextSend(400, "Invalid To header");
    const run = (now: Date) =>
      sendDue({ db: connection.db, log: silent, mailboxFor: ready.mailboxFor, now: () => now })();

    await run(MONDAY);
    // Ava's was refused; a failure doesn't hold the minute, so Ben's went.
    expect((await outreach.messagesOf(connection.db, ava.thread.id))[0]).toMatchObject({
      status: "failed",
      error: "Gmail answered 400: Invalid To header",
    });
    expect((await outreach.messagesOf(connection.db, ben.thread.id))[0]?.status).toBe("sent");

    const cara = await queuePitch(ready, await addCreator(ready.project.id, "Cara"), MONDAY);
    const dan = await queuePitch(ready, await addCreator(ready.project.id, "Dan"), MONDAY);
    await run(new Date(MONDAY.getTime() + 60_000));
    const statuses = async () =>
      Promise.all(
        [cara, dan].map(
          async ({ thread }) => (await outreach.messagesOf(connection.db, thread.id))[0]?.status,
        ),
      );
    expect(await statuses()).toEqual(["sent", "queued"]);
    await run(new Date(MONDAY.getTime() + 120_000));
    expect(await statuses()).toEqual(["sent", "sent"]);
    // Ava's refused message stays failed: nothing sent it again.
    expect(ready.gmail.sent.map((s) => s.text.match(/^To: (.+)$/m)?.[1]?.trim())).toEqual([
      "ben@example.com",
      "cara@example.com",
      "dan@example.com",
    ]);
  });
});

describe("the mailbox's reading, every five minutes", () => {
  /** A pitch sent to a new creator, ready for what comes back. */
  const pitched = async (slug: string, name: string) => {
    const ready = await mailboxReady(slug);
    const creator = await addCreator(ready.project.id, name);
    const queued = await queuePitch(ready, creator, MONDAY);
    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => MONDAY,
    })();
    const read = readMailboxes({ db: connection.db, log: silent, mailboxFor: ready.mailboxFor });
    // The first read takes the last day, and keeps the history id: Piggy's own sent message is skipped.
    await read({ projectId: ready.project.id });
    expect(
      (await outreach.messagesOf(connection.db, queued.thread.id)).map((m) => m.direction),
    ).toEqual(["out"]);
    return { ...ready, creator, ...queued, read };
  };

  const replyFrom = (who: string, text: string) =>
    messagePart(
      {
        From: `${who} <${who.toLowerCase()}@example.com>`,
        Subject: "Re: Your sunscreen video",
        "Message-ID": `<${randomUUID()}@mail.example.com>`,
      },
      [plainPart(text)],
    );

  it("stores a reply in its thread, moves the creator to Replied, and makes an answer task for the agents", async () => {
    const { project, creator, thread, gmail, read } = await pitched("reply", "Maya");
    gmail.deliver({
      id: "r1",
      threadId: "thread1",
      payload: replyFrom("Maya", "Sounds interesting! What's the share?\r\n\r\n> Hi!"),
    });
    await read({ projectId: project.id });
    await read({ projectId: project.id });

    const messages = await outreach.messagesOf(connection.db, thread.id);
    expect(messages.map((m) => [m.direction, m.author, m.status])).toEqual([
      ["out", "agent", "sent"],
      ["in", "creator", "received"],
    ]);
    expect(messages[1]?.body).toContain("What's the share?");
    expect((await outreach.threadOf(connection.db, project.id, thread.id))?.status).toBe("replied");
    expect((await creators.get(connection.db, project.id, creator.id))?.stage).toBe("replied");
    const answers = (await tasks.list(connection.db)).filter(
      (task) => task.kind === "answer" && task.projectId === project.id,
    );
    expect(answers).toHaveLength(1);
    expect(answers[0]?.payload).toEqual({ thread: thread.id, message: messages[1]?.id });
    expect(answers[0]?.title).toBe("Answer Maya");
  });

  it("takes STOP by rule: the address suppressed, the creator opted out, the thread closed, no task", async () => {
    const { project, creator, thread, gmail, read } = await pitched("stop", "Lena");
    gmail.deliver({ id: "r2", threadId: "thread1", payload: replyFrom("Lena", "STOP") });
    await read({ projectId: project.id });
    expect(await outreach.isSuppressed(connection.db, project.id, "LENA@example.com ")).toBe(true);
    expect(await outreach.suppressionCounts(connection.db, project.id)).toEqual([
      { reason: "stopped", count: 1 },
    ]);
    expect((await creators.get(connection.db, project.id, creator.id))?.stage).toBe("opted_out");
    expect((await outreach.threadOf(connection.db, project.id, thread.id))?.status).toBe("closed");
    expect((await tasks.list(connection.db)).some((t) => t.projectId === project.id)).toBe(false);
  });

  it("takes a bounce by the Message-ID it carries: the address suppressed, the stage left as it was", async () => {
    const { project, creator, message, gmail, read } = await pitched("bounce", "Noor");
    gmail.deliver({
      id: "b1",
      threadId: "elsewhere",
      payload: messagePart(
        {
          From: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
          Subject: "Delivery Status Notification (Failure)",
          "Content-Type": 'multipart/report; report-type=delivery-status; boundary="b"',
        },
        [
          plainPart("Address not found\r\nYour message wasn't delivered to noor@example.com"),
          {
            mimeType: "text/rfc822-headers",
            headers: [],
            body: {
              size: 1,
              data: Buffer.from(`Message-ID: ${message.rfc822MessageId}\r\n`).toString("base64url"),
            },
          },
        ],
        "multipart/report",
      ),
    });
    await read({ projectId: project.id });
    expect(await outreach.suppressionCounts(connection.db, project.id)).toEqual([
      { reason: "bounced", count: 1 },
    ]);
    expect((await creators.get(connection.db, project.id, creator.id))?.stage).toBe("contacted");
  });

  it("takes a complaint: the address suppressed, and the mailbox paused, so the next send waits", async () => {
    const ready = await pitched("complaint", "Ivy");
    const { project, creator, message, gmail, read, connectionId } = ready;
    gmail.deliver({
      id: "c1",
      threadId: "arf",
      payload: messagePart(
        {
          From: "Yahoo FBL <feedback@arf.mail.yahoo.com>",
          Subject: "FW: Your sunscreen video",
          "Content-Type": "multipart/report; report-type=feedback-report",
        },
        [
          plainPart("This is an email abuse report for an email message received."),
          {
            mimeType: "message/rfc822",
            headers: [],
            body: { size: 0 },
            parts: [
              {
                mimeType: "text/plain",
                headers: [{ name: "Message-ID", value: message.rfc822MessageId ?? "" }],
                body: { size: 1, data: Buffer.from("Hi!").toString("base64url") },
              },
            ],
          },
        ],
        "multipart/report",
      ),
    });
    await read({ projectId: project.id });
    expect(await outreach.suppressionCounts(connection.db, project.id)).toEqual([
      { reason: "complained", count: 1 },
    ]);
    expect((await creators.get(connection.db, project.id, creator.id))?.stage).toBe("opted_out");
    expect((await outreach.mailboxState(connection.db, connectionId))?.pausedAt).toBeInstanceOf(
      Date,
    );

    // Another creator's pitch, due: it waits while the mailbox is paused, and goes once unpaused.
    const next = await queuePitch(ready, await addCreator(project.id, "Omar"), MONDAY);
    const later = new Date(MONDAY.getTime() + 60_000);
    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => later,
    })();
    expect((await outreach.messagesOf(connection.db, next.thread.id))[0]?.status).toBe("queued");
    await outreach.unpause(connection.db, connectionId);
    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => later,
    })();
    expect((await outreach.messagesOf(connection.db, next.thread.id))[0]?.status).toBe("sent");
  });

  it("fails a waiting message to an address suppressed since it was queued", async () => {
    const ready = await mailboxReady("since");
    const pia = await addCreator(ready.project.id, "Pia");
    const queued = await queuePitch(ready, pia, MONDAY);
    await outreach.suppress(connection.db, {
      projectId: ready.project.id,
      address: "pia@example.com",
      reason: "unsubscribed",
      messageId: null,
      connectionId: ready.connectionId,
    });
    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => MONDAY,
    })();
    expect((await outreach.messagesOf(connection.db, queued.thread.id))[0]).toMatchObject({
      status: "failed",
      error: "Not sent: the address was suppressed (unsubscribed).",
    });
    expect(ready.gmail.sent).toHaveLength(0);
  });

  it("reads the last day again when Google no longer has the history id", async () => {
    const { project, thread, gmail, read } = await pitched("expired", "Rae");
    gmail.forgetHistory();
    gmail.deliver({ id: "r9", threadId: "thread1", payload: replyFrom("Rae", "Tell me more") });
    await read({ projectId: project.id });
    expect((await outreach.messagesOf(connection.db, thread.id)).map((m) => m.direction)).toEqual([
      "out",
      "in",
    ]);
    expect(gmail.calls.filter((c) => c === "GET /gmail/v1/users/me/messages").length).toBe(2);
  });
});

describe("the follow_up rule", () => {
  it("asks for a follow-up once, on the day the program's wait has passed, and stops after its follow-ups", async () => {
    const ready = await mailboxReady("follow");
    const sol = await addCreator(ready.project.id, "Sol");
    const { thread } = await queuePitch(ready, sol, MONDAY);
    await sendDue({
      db: connection.db,
      log: silent,
      mailboxFor: ready.mailboxFor,
      now: () => MONDAY,
    })();
    const followUps = async () =>
      (await tasks.list(connection.db)).filter(
        (task) => task.kind === "follow_up" && task.projectId === ready.project.id,
      );
    const rules = (now: Date) => runRules({ db: connection.db, log: silent, now: () => now })();

    await rules(new Date(MONDAY.getTime() + 3 * DAY_MS));
    expect(await followUps()).toHaveLength(0);
    await rules(new Date(MONDAY.getTime() + 4 * DAY_MS));
    await rules(new Date(MONDAY.getTime() + 5 * DAY_MS));
    const made = await followUps();
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      title: "Follow up with Sol, 1 of 2",
      payload: { thread: thread.id },
      dueAt: new Date(MONDAY.getTime() + 4 * DAY_MS),
    });

    // Its two follow-ups sent, the next Monday and Tuesday: no third is asked for.
    for (const n of [1, 2]) {
      const id = randomUUID();
      const at = new Date(MONDAY.getTime() + (6 + n) * DAY_MS);
      await outreach.queue(
        connection.db,
        { thread },
        {
          id,
          kind: "follow_up",
          author: "agent",
          agentId: null,
          subject: "Re: Your sunscreen video",
          body: "Just checking in.",
          scheduledFor: at,
          rfc822MessageId: messageIdFor(id, ADDRESS),
          unsubscribeUrl: `https://k.test/u/${id}`,
        },
      );
      await sendDue({
        db: connection.db,
        log: silent,
        mailboxFor: ready.mailboxFor,
        now: () => at,
      })();
    }
    expect(ready.gmail.sent.at(-1)?.threadId).toBe("thread1");
    expect(ready.gmail.sent.at(-1)?.text).toMatch(
      /\r\nIn-Reply-To: <[^>]+>\r\nReferences: <[^>]+>\r\n <[^>]+>\r\n/,
    );
    await rules(new Date(MONDAY.getTime() + 60 * DAY_MS));
    expect(await followUps()).toHaveLength(1);
  });
});
