/**
 * **Which phone a visitor holds, from their browser's user agent, each a
 * row in order:** the first whose pattern matches. An iPhone or iPad (in
 * Safari, or the TikTok and Instagram apps' own browsers, which say
 * iPhone too) gets a code and Apple's redeem screen; an Android phone,
 * Google Play with the creator in its referrer; anything else is a
 * computer and sees a QR code. An iPad on iPadOS 13 or later asks for the
 * desktop site and says Macintosh: it is a computer here, and the page's
 * word in plain text is how it redeems.
 */
const deviceRows = [
  { device: "ios", pattern: /\b(?:iPhone|iPad|iPod)\b/ },
  { device: "android", pattern: /\bAndroid\b/ },
] as const;

export type Device = (typeof deviceRows)[number]["device"] | "computer";

export const deviceOf = (userAgent: string | null | undefined): Device =>
  deviceRows.find((row) => row.pattern.test(userAgent ?? ""))?.device ?? "computer";
