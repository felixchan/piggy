/**
 * **Who a message is from, all of it from settings:** the project's name
 * (the first line), and the mailbox's own settings: the payer, the
 * signature and the postal address of the footer. Nothing here is
 * anyone's in particular.
 */
export interface Sender {
  projectName: string;
  payer: string;
  signature: string;
  postalAddress: string;
}

/** What an agent wrote, and where its unsubscribe goes. */
export interface Draft {
  text: string;
  /** The `/u/<token>` link for this message. */
  unsubscribeUrl: string;
  /** The hosts its text may link to (the program's `outreachLinkHosts`); a subdomain counts. */
  linkHosts: readonly string[];
}

export type Composed = { ok: true; body: string } | { ok: false; refused: string };

/** **Piggy's first line,** whatever the agent wrote. */
export const firstLine = (projectName: string): string =>
  `I'm ${projectName}'s AI assistant, not a person.`;

const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The first line as an agent might have copied it: any case, either apostrophe, any spacing. */
const firstLineAnywhere = (projectName: string) =>
  new RegExp(
    literally(firstLine(projectName))
      .replace(/'/g, "['’]")
      .replace(/ /g, "\\s+")
      .replace(/\\\.$/, "[.!]?"),
    "gi",
  );

/** The agent's text without its own copy of the first line, its blank lines kept to one. */
export const withoutFirstLine = (text: string, projectName: string): string =>
  text
    .replace(firstLineAnywhere(projectName), "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** **Piggy's footer**: the signature, the payer, the address, and the way out. */
export const footer = (sender: Sender, unsubscribeUrl: string): string =>
  [
    "-- ",
    sender.signature,
    `A commercial message from ${sender.payer}`,
    sender.postalAddress,
    `Reply STOP, or unsubscribe: ${unsubscribeUrl}`,
  ].join("\n");

const HOST = /(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}/i.source;
const LINK = new RegExp(
  `\\b(?:https?://|www\\.)[^\\s<>()]+|(?<![@\\w.-])${HOST}(?:/[^\\s<>()]*)?`,
  "gi",
);

/** Every link in a plain text, as written: an address with or without its scheme, or a bare host. */
export const linksIn = (text: string): string[] =>
  [...text.matchAll(LINK)].map((match) => match[0].replace(/[.,;:!?)\]'"]+$/, ""));

/** A link's host, lower-cased; undefined when it isn't one. */
const hostOf = (link: string): string | undefined => {
  try {
    return new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

/** Whether a link goes to one of the hosts, or a subdomain of one. */
export const linkAllowed = (link: string, hosts: readonly string[]): boolean => {
  const host = hostOf(link);
  return host !== undefined && hosts.some((h) => host === h || host.endsWith(`.${h}`));
};

/**
 * **The message Piggy sends:** its first line, then what the agent wrote
 * (its own copy of the first line removed rather than doubled), then the
 * footer. Plain text. A link in the agent's text to any host the program
 * doesn't allow refuses it, naming the link.
 */
export const composeBody = (sender: Sender, draft: Draft): Composed => {
  const text = withoutFirstLine(draft.text, sender.projectName);
  const refused = linksIn(text).filter((link) => !linkAllowed(link, draft.linkHosts));
  if (refused.length > 0) {
    const allowed = draft.linkHosts.length === 0 ? "none" : draft.linkHosts.join(", ");
    return {
      ok: false,
      refused: `a link that isn't allowed: ${refused.join(", ")}; a message may link only to the program's sites (${allowed}) and its unsubscribe`,
    };
  }
  if (text.length === 0) return { ok: false, refused: "nothing is written besides the first line" };
  return {
    ok: true,
    body: [firstLine(sender.projectName), text, footer(sender, draft.unsubscribeUrl)].join("\n\n"),
  };
};
