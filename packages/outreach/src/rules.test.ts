import { describe, expect, it } from "vitest";
import { ownLines, replyRules, saysStop, settleReply } from "./reply-rules.ts";
import { type SendFacts, sendRefusal, sendRules, standingRefusal } from "./send-rules.ts";

const NOW = new Date("2026-11-02T15:00:00Z");
const DAY_MS = 86_400_000;

/** A pitch every rule lets through. */
const fit: SendFacts = {
  kind: "pitch",
  creator: {
    name: "Maya",
    email: "maya@example.com",
    emailSourceUrl: "https://linktr.ee/maya.sun",
    emailFoundAt: new Date("2026-10-30T12:00:00Z"),
    country: "us",
  },
  territories: ["us", "au", "nz"],
  stage: "candidate",
  suppressed: false,
  thread: null,
  now: NOW,
  followUpDays: [4, 7],
  maxFollowUps: 2,
  unsubscribeBase: "https://piggy.example.test",
  day: { at: NOW, sends: 0, cap: 5, rampDay: 0 },
  agent: { used: 0, limit: 30 },
  mailbox: { status: "ok", paused: false },
};

const waited = {
  status: "open" as const,
  replied: false,
  followUps: 0,
  lastOutAt: new Date(NOW.getTime() - 5 * DAY_MS),
};

describe("the send rules", () => {
  it("are the eight send rules and the thread's, in order", () => {
    expect(sendRules.map((rule) => rule.key)).toEqual([
      "published_address",
      "country",
      "not_suppressed",
      "stage",
      "thread",
      "follow_ups",
      "unsubscribe",
      "cap",
      "mailbox",
    ]);
    expect(sendRefusal(fit)).toBeNull();
  });

  it("each refuses alone, with its sentence", () => {
    const cases: [string, Partial<SendFacts>, string][] = [
      [
        "published_address",
        { creator: { ...fit.creator, emailSourceUrl: null } },
        "Maya has no published address: give their business email and the page it was published on (creators.update)",
      ],
      [
        "country",
        { creator: { ...fit.creator, country: "gb" } },
        "Maya is in GB, outside the program's territories (US, AU, NZ)",
      ],
      [
        "not_suppressed",
        { suppressed: true },
        "the address is on the suppression list: it never hears from Piggy again",
      ],
      ["stage", { stage: "declined" }, "the creator is Declined: no one writes to them"],
      [
        "thread",
        { thread: waited },
        "a pitch goes once: this creator has a thread; follow up on it",
      ],
      [
        "follow_ups",
        {
          kind: "follow_up",
          thread: { ...waited, lastOutAt: new Date(NOW.getTime() - 3 * DAY_MS) },
        },
        "a follow-up waits 4 days after Piggy's last message: it may go from 2026-11-03T15:00:00.000Z",
      ],
      [
        "unsubscribe",
        { unsubscribeBase: null },
        "Piggy has no public address for the unsubscribe link: set PIGGY_PUBLIC_URL",
      ],
      [
        "cap",
        { day: { at: NOW, sends: 5, cap: 5, rampDay: 3 } },
        "the mailbox's cap for 2026-11-02 is reached: 5 a day, on day 3 of its ramp",
      ],
      [
        "mailbox",
        { mailbox: { status: "ok", paused: true } },
        "the mailbox is paused after a complaint, until the owner unpauses it on Outreach",
      ],
    ];
    for (const [rule, changes, sentence] of cases) {
      expect(sendRefusal({ ...fit, ...changes }), rule).toEqual({ rule, sentence });
    }
  });

  it("let a follow-up go once it has waited, and stop after the program's follow-ups or a reply", () => {
    const followUp = (thread: Partial<typeof waited>) =>
      sendRefusal({ ...fit, kind: "follow_up", thread: { ...waited, ...thread } });
    expect(followUp({})).toBeNull();
    // The second waits 7 days after the first.
    expect(followUp({ followUps: 1 })?.sentence).toMatch(/^a follow-up waits 7 days/);
    expect(followUp({ followUps: 1, lastOutAt: new Date(NOW.getTime() - 7 * DAY_MS) })).toBeNull();
    expect(followUp({ followUps: 2 })?.sentence).toBe(
      "the thread has had its 2 follow-ups without a reply: stop",
    );
    expect(followUp({ replied: true })?.sentence).toBe(
      "they replied: answer with a reply, not a follow-up",
    );
  });

  it("send a reply only on a thread they wrote on, and nothing before a pitch", () => {
    expect(sendRefusal({ ...fit, kind: "reply", thread: waited })?.sentence).toBe(
      "a reply answers theirs, and they haven't written on this thread",
    );
    expect(sendRefusal({ ...fit, kind: "reply", thread: { ...waited, replied: true } })).toBeNull();
    expect(sendRefusal({ ...fit, kind: "follow_up" })?.sentence).toBe(
      "no thread with this creator: pitch first",
    );
  });

  it("hold an agent to its own cap, and refuse without a mailbox or with a failing one", () => {
    expect(sendRefusal({ ...fit, agent: { used: 30, limit: 30 } })?.sentence).toBe(
      "this agent's outreach.send cap is reached: 30 a day",
    );
    expect(sendRefusal({ ...fit, mailbox: null })?.sentence).toBe(
      "no mailbox: connect Gmail on the project's page",
    );
    expect(sendRefusal({ ...fit, mailbox: { status: "failing", paused: false } })?.rule).toBe(
      "mailbox",
    );
  });

  it("run again at send time: a suppression or a closed stage fails the message, a paused mailbox keeps it waiting", () => {
    const standing = { stage: fit.stage, suppressed: false, mailbox: fit.mailbox };
    expect(standingRefusal(standing)).toBeNull();
    expect(standingRefusal({ ...standing, suppressed: true })).toMatchObject({
      rule: "not_suppressed",
      atSend: "fail",
    });
    expect(standingRefusal({ ...standing, stage: "opted_out" })).toMatchObject({
      rule: "stage",
      atSend: "fail",
    });
    expect(standingRefusal({ ...standing, mailbox: { status: "ok", paused: true } })).toMatchObject(
      { rule: "mailbox", atSend: "wait" },
    );
  });
});

describe("the reply rules", () => {
  const reply = { from: "Maya <maya@example.com>", subject: "Re: Your video", reportType: null };

  it("are unsubscribed, stopped, bounced and complained, in order", () => {
    expect(replyRules.map((rule) => rule.reason)).toEqual([
      "unsubscribed",
      "stopped",
      "bounced",
      "complained",
    ]);
  });

  it("take STOP and the like from a reply's own first lines, whole words in any case", () => {
    for (const text of [
      "STOP",
      "Please remove me from your list.",
      "unsubscribe\nthanks",
      "Opt-out",
    ]) {
      expect(settleReply({ ...reply, text }), text).toBe("stopped");
    }
    for (const text of [
      "Sounds interesting, tell me more!",
      "Unstoppable idea. What's the share?",
      "Hi!\n\nOn Mon, 2 Nov 2026, Tidewise wrote:\n> Reply STOP, or unsubscribe",
      "Line one\nline two\nline three\nstop",
    ]) {
      expect(settleReply({ ...reply, text }), text).toBeNull();
    }
    expect(ownLines("Hi\n\n> quoted\nstop")).toEqual(["Hi"]);
    expect(saysStop("Hi\n-- \nstop")).toBe(false);
  });

  it("take the List-Unsubscribe mailto, a bounce and a complaint", () => {
    expect(settleReply({ ...reply, subject: "unsubscribe", text: "" })).toBe("unsubscribed");
    expect(
      settleReply({
        from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>",
        subject: "Delivery Status Notification (Failure)",
        text: "Address not found\nYour message wasn't delivered to maya@example.com",
        reportType: "delivery-status",
      }),
    ).toBe("bounced");
    expect(
      settleReply({
        from: "Yahoo FBL <feedback@arf.mail.yahoo.com>",
        subject: "FW: Your sunscreen video",
        text: "This is an email abuse report for an email message received.",
        reportType: "feedback-report",
      }),
    ).toBe("complained");
  });
});
