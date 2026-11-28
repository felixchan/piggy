import { z } from "zod";

/**
 * Where a link is placed, one row each: what it is called, and the word its
 * links' campaign tokens begin with (a city page's are `city-…`).
 */
export const linkChannels = {
  "city-page": { title: "City page", prefix: "city" },
  video: { title: "Video", prefix: "video" },
  story: { title: "Story", prefix: "story" },
  post: { title: "Post", prefix: "post" },
  site: { title: "Site", prefix: "site" },
  other: { title: "Other", prefix: "other" },
} as const satisfies Record<string, { title: string; prefix: string }>;
export type LinkChannel = keyof typeof linkChannels;
export const linkChannelKeys = Object.keys(linkChannels) as [LinkChannel, ...LinkChannel[]];
export const LinkChannel = z.enum(linkChannelKeys);

/** Apple's limit on a campaign token, the `ct` of a campaign link. */
export const CAMPAIGN_TOKEN_MAX = 30;

/**
 * A campaign token as Piggy makes them: from a stricter set than Apple's
 * (`a–z`, `0–9`, single hyphens), so one never needs escaping.
 */
export const CampaignToken = z
  .string()
  .max(CAMPAIGN_TOKEN_MAX)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "lowercase letters, digits and single hyphens");

const LinkName = z.string().trim().min(1).max(120);
const LinkNote = z.string().trim().max(500);

/** `POST /api/projects/:slug/links`: where it goes and what the owner calls it. Its token is made. */
export const NewLink = z.object({
  channel: LinkChannel,
  name: LinkName,
  note: LinkNote.default(""),
});
export type NewLink = z.infer<typeof NewLink>;

/** `PATCH …/links/:id`: a new name or note. The token never changes, so its counts stay whole. */
export const LinkPatch = z
  .object({ name: LinkName, note: LinkNote })
  .partial()
  .refine((patch) => patch.name !== undefined || patch.note !== undefined, "a name or a note");
export type LinkPatch = z.infer<typeof LinkPatch>;
