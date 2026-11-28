/**
 * The store links a code page sends a phone to. Each is the store's own documented shape; nothing else passes.
 */

/** Apple's redeem screen, with the code filled in: `https://apps.apple.com/redeem?ctx=offercodes&id=…&code=…`. */
export const redeemUrl = (appStoreId: string, code: string): string => {
  const url = new URL("https://apps.apple.com/redeem");
  url.searchParams.set("ctx", "offercodes");
  url.searchParams.set("id", appStoreId);
  url.searchParams.set("code", code);
  return url.toString();
};

/** The install referrer a code page hands Google Play: `creator=<word>`, which the app reads once. */
export const referrerOf = (word: string): string => `creator=${word}`;

/**
 * Google Play's page for the app, with the creator in its install
 * referrer, URL-encoded once as Play expects:
 * `…/details?id=<package>&referrer=creator%3DMAYA`.
 */
export const playUrl = (androidPackage: string, word: string): string =>
  `https://play.google.com/store/apps/details?id=${encodeURIComponent(androidPackage)}&referrer=${encodeURIComponent(referrerOf(word))}`;
