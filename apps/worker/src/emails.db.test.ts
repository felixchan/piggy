import { sesApi } from "@piggy/connector-ses";
import { fakeSes } from "@piggy/connector-ses/fake";
import { type Connection, connect, emails, projects } from "@piggy/db";
import { freshDatabase } from "@piggy/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type MailerFor, sendEmails } from "./emails/send.ts";

// AWS's own example key, from its documentation: never a real one.
const KEY = {
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
};
const NOW = new Date("2026-10-30T15:00:00Z");

let connection: Connection;
const db = () => connection.db;
beforeAll(async () => {
  connection = connect(await freshDatabase("worker_emails"));
});
afterAll(() => connection?.close());

const log = () => {};

/** A project's mailer: the real SES client, signing, over the fake's fetch. */
const mailerOf =
  (fake: ReturnType<typeof fakeSes>): MailerFor =>
  async (_, signal) =>
    sesApi({
      settings: { from: "hello@example.com", region: "us-east-2" },
      secret: KEY,
      fetch: fake.fetch,
      signal,
    });

const newSes = () => fakeSes({ accessKeyId: KEY.accessKeyId });

const signIn = (projectId: string, ref: string, to = "maya@example.com") =>
  emails.write(db(), {
    project: { id: projectId, theme: null },
    kind: "sign_in",
    ref,
    creatorId: null,
    to,
    data: { app: "Tidewise", link: `https://creators.example.com/auth/${ref}`, minutes: 15 },
  });

const project = (slug: string) =>
  projects.create(db(), {
    slug,
    name: "Tidewise",
    hue: "amber",
    context: { countries: ["us"], competitors: [], terms: [] },
  });

describe("emails.send, against a fake SES", () => {
  it("queues an email once by its key, and sends it once, from the app's name", async () => {
    const tidewise = await project("mail-once");
    const ses = newSes();
    expect(await signIn(tidewise.id, "a")).toBeDefined();
    // The same key again: nothing is queued.
    expect(await signIn(tidewise.id, "a")).toBeUndefined();
    const send = sendEmails({ db: db(), mailerFor: mailerOf(ses), log, now: () => NOW });
    await send({ projectId: tidewise.id });
    await send({ projectId: tidewise.id });
    expect(
      ses.sent.map((m) => [
        m.FromEmailAddress,
        m.Destination.ToAddresses,
        m.Content.Simple.Subject.Data,
      ]),
    ).toEqual([
      ['"Tidewise" <hello@example.com>', ["maya@example.com"], "Your link to sign in to Tidewise"],
    ]);
    expect(ses.sent[0]?.Content.Simple.Body.Text.Data).toContain(
      "Sign in: https://creators.example.com/auth/a",
    );
    expect(await emails.byKey(db(), "sign_in:a")).toMatchObject({
      status: "sent",
      messageId: "fake-0001",
      sentAt: NOW,
    });
  });

  it("fails an email whose reply was lost, and never sends it again", async () => {
    const tidewise = await project("mail-lost");
    const ses = newSes();
    await signIn(tidewise.id, "lost");
    ses.loseNextReply();
    const send = sendEmails({ db: db(), mailerFor: mailerOf(ses), log, now: () => NOW });
    await send({ projectId: tidewise.id });
    await send({});
    expect(ses.sent).toHaveLength(1);
    expect(await emails.byKey(db(), "sign_in:lost")).toMatchObject({ status: "failed" });
  });

  it("fails an email SES refuses, with its words", async () => {
    const tidewise = await project("mail-refused");
    const ses = newSes();
    ses.reject("gone@example.com");
    await signIn(tidewise.id, "refused", "gone@example.com");
    await sendEmails({ db: db(), mailerFor: mailerOf(ses), log })({ projectId: tidewise.id });
    expect((await emails.byKey(db(), "sign_in:refused"))?.error).toBe(
      "SesRefused: SES answered 400 MessageRejected: Email address is not verified: gone@example.com.",
    );
  });

  it("keeps the email waiting while the project's SES isn't checked ok", async () => {
    const tidewise = await project("mail-waits");
    await signIn(tidewise.id, "waits");
    await sendEmails({ db: db(), mailerFor: async () => null, log })({});
    expect(await emails.byKey(db(), "sign_in:waits")).toMatchObject({ status: "queued" });
  });
});
