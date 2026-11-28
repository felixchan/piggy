import { CAMPAIGN_TOKEN_MAX, type LinkChannel, linkChannels } from "./link.ts";

/** A name's words in a token's letters: accents dropped, every other run of signs one hyphen. */
const wordsOf = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** The first `length` characters, never ending on a hyphen. */
const cut = (token: string, length: number): string => token.slice(0, length).replace(/-+$/, "");

/**
 * The campaign token for a new link: the channel's word, then the name's
 * (`city-sydney`, `video-uv-myth-1`), cut to fit Apple's 30 characters, and
 * made unique among the project's tokens with a counter (`city-sydney-2`).
 * It is made once; a renamed link keeps it.
 */
export const campaignToken = (
  channel: LinkChannel,
  name: string,
  taken: Iterable<string>,
): string => {
  const base = [linkChannels[channel].prefix, wordsOf(name)].filter(Boolean).join("-");
  const used = new Set(taken);
  for (let n = 1; ; n += 1) {
    const counter = n === 1 ? "" : `-${n}`;
    const token = `${cut(base, CAMPAIGN_TOKEN_MAX - counter.length)}${counter}`;
    if (!used.has(token)) return token;
  }
};
