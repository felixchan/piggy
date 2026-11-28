import { describe, expect, it } from "vitest";
import { composeBody, firstLine, linksIn } from "./compose.ts";
import { headersOf, messageIdFor, renderMessage, unsubscribeMailto } from "./raw.ts";

const sender = {
  projectName: "Tidewise",
  payer: "Example Co.",
  signature: "Tidewise's assistant (AI), writing for Tidewise's founder",
  postalAddress: "PO Box 100, Austin, TX 78701",
};
const unsubscribeUrl = "https://piggy.example.test/u/abc";
const draft = (text: string, linkHosts: string[] = ["example.com"]) =>
  composeBody(sender, { text, unsubscribeUrl, linkHosts });

const body = (text: string) => {
  const composed = draft(text);
  if (!composed.ok) throw new Error(composed.refused);
  return composed.body;
};

describe("the message Piggy composes", () => {
  it("opens with Piggy's first line, the project's name in it", () => {
    expect(firstLine("Tidewise")).toBe("I'm Tidewise's AI assistant, not a person.");
    expect(body("Hi Maya,\n\nYour sunscreen video was great.").split("\n")[0]).toBe(
      "I'm Tidewise's AI assistant, not a person.",
    );
  });

  it("makes the first line once, even when the agent wrote it, in any case or apostrophe", () => {
    for (const text of [
      "I'm Tidewise's AI assistant, not a person.\n\nHi Maya,",
      "Hi Maya, i’m tidewise’s AI  assistant, not a person!\nYour video.",
    ]) {
      const made = body(text);
      expect(made.match(/AI\s+assistant, not a person/gi), text).toHaveLength(1);
      expect(made.startsWith("I'm Tidewise's AI assistant, not a person.\n\nHi Maya,")).toBe(true);
    }
  });

  it("ends with Piggy's footer: the signature, the payer, the address and the way out", () => {
    expect(body("Hi Maya,").split("\n\n").at(-1)).toBe(
      [
        "-- ",
        "Tidewise's assistant (AI), writing for Tidewise's founder",
        "A commercial message from Example Co.",
        "PO Box 100, Austin, TX 78701",
        "Reply STOP, or unsubscribe: https://piggy.example.test/u/abc",
      ].join("\n"),
    );
  });

  it("refuses every link that isn't the program's, and allows its own and their subdomains", () => {
    expect(draft("See https://example.com and go.example.com/maya.").ok).toBe(true);
    expect(draft("Write to maya@example.com, or reply here.").ok).toBe(true);
    for (const link of ["https://bit.ly/x", "www.example.org", "tracker.example.org/p.gif"]) {
      expect(draft(`Hi, see ${link} today.`), link).toEqual({
        ok: false,
        refused: `a link that isn't allowed: ${link}; a message may link only to the program's sites (example.com) and its unsubscribe`,
      });
    }
    expect(draft("https://example.com", []).ok).toBe(false);
    expect(linksIn("Read it (https://example.com/a), then example.com.")).toEqual([
      "https://example.com/a",
      "example.com",
    ]);
  });

  it("refuses a draft that was only the first line", () => {
    expect(draft("I'm Tidewise's AI assistant, not a person.")).toEqual({
      ok: false,
      refused: "nothing is written besides the first line",
    });
  });
});

describe("the headers", () => {
  const envelope = {
    from: { name: "Tidewise (AI assistant)", address: "hello@tidewise-mail.test" },
    to: "maya@example.com",
    subject: "Your sunscreen video",
    date: new Date("2026-11-02T15:00:00Z"),
    messageId: messageIdFor("0d5c2b0e-7b1a-4c9e-9f00-3f5a2c1b9e01", "hello@tidewise-mail.test"),
    inReplyTo: null,
    references: [],
    unsubscribe: { url: unsubscribeUrl, mailto: unsubscribeMailto("hello@tidewise-mail.test") },
    body: "I'm Tidewise's AI assistant, not a person.\n\nHi Maya,",
  };

  it("carry From, To, Subject, Date and Message-ID, and List-Unsubscribe exactly as Gmail asks", () => {
    expect(headersOf(envelope)).toEqual([
      ["From", '"Tidewise (AI assistant)" <hello@tidewise-mail.test>'],
      ["To", "maya@example.com"],
      ["Subject", "Your sunscreen video"],
      ["Date", "Mon, 02 Nov 2026 15:00:00 +0000"],
      ["Message-ID", "<0d5c2b0e-7b1a-4c9e-9f00-3f5a2c1b9e01@tidewise-mail.test>"],
      [
        "List-Unsubscribe",
        "<https://piggy.example.test/u/abc>, <mailto:hello@tidewise-mail.test?subject=unsubscribe>",
      ],
      ["List-Unsubscribe-Post", "List-Unsubscribe=One-Click"],
      ["MIME-Version", "1.0"],
      ["Content-Type", "text/plain; charset=utf-8"],
      ["Content-Transfer-Encoding", "base64"],
    ]);
  });

  it("give a reply In-Reply-To the message it answers, and References every one before it", () => {
    const reply = renderMessage({
      ...envelope,
      subject: "Re: Your sunscreen video",
      inReplyTo: "<reply-1@mail.example.com>",
      references: ["<pitch-1@tidewise-mail.test>", "<reply-1@mail.example.com>"],
    });
    expect(reply).toContain("\r\nIn-Reply-To: <reply-1@mail.example.com>\r\n");
    expect(reply).toContain(
      "\r\nReferences: <pitch-1@tidewise-mail.test>\r\n <reply-1@mail.example.com>\r\n",
    );
  });

  it("encode a subject or a name that isn't ASCII, and the body as base64 UTF-8 with CRLF lines", () => {
    const raw = renderMessage({
      ...envelope,
      subject: "Élodie, ton vidéo ☀",
      body: "Bonjour\nÉlodie",
    });
    expect(raw).toContain("Subject: =?UTF-8?B?");
    const [, encoded] = raw.split("\r\n\r\n");
    expect(
      new TextDecoder().decode(
        Uint8Array.from(atob((encoded ?? "").replace(/\r\n/g, "")), (c) => c.charCodeAt(0)),
      ),
    ).toBe("Bonjour\r\nÉlodie");
  });
});
