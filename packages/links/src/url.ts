/** Apple's campaign link: the app's page, with the provider and campaign tokens. */
export const APP_STORE_LINK_BASE = "https://apps.apple.com/app/apple-store/id";

/** What a campaign link is made of besides its token, and may still be missing. */
export const linkParts = ["appId", "providerToken"] as const;
export type LinkPart = (typeof linkParts)[number];

export interface AppStoreLink {
  /** The link, with any part still missing left out. */
  url: string;
  /** The parts left out; none once the link is whole. */
  missing: LinkPart[];
}

/** What a project's links still lack: the same for every one of them. */
export const missingParts = (
  appId: string | undefined,
  providerToken: string | undefined,
): LinkPart[] => {
  const given: Record<LinkPart, string | undefined> = { appId, providerToken };
  return linkParts.filter((part) => !given[part]);
};

/**
 * A campaign link, as Apple's "Manage campaigns" writes it:
 * `https://apps.apple.com/app/apple-store/id<appId>?pt=<provider>&ct=<campaign>&mt=8`.
 * Before launch there is no app id or provider token yet: each is left out,
 * and named in `missing`.
 */
export const appStoreLink = (
  appId: string | undefined,
  providerToken: string | undefined,
  campaign: string,
): AppStoreLink => {
  // In Apple's order: pt, ct, mt.
  const query = new URLSearchParams({
    ...(providerToken && { pt: providerToken }),
    ct: campaign,
    mt: "8",
  });
  return {
    url: `${APP_STORE_LINK_BASE}${appId ?? ""}?${query}`,
    missing: missingParts(appId, providerToken),
  };
};
