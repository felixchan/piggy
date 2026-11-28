import { z } from "zod";

/**
 * **A project's theme:** the tokens its creators' portal is drawn in (type,
 * colours, spacing), read from the app's own site, so the portal looks like
 * the app and never like Piggy. Stored with the project; a
 * second app gets its own. The portal's CSS is these variables and nothing
 * raw.
 */

/**
 * **The tokens the portal reads, each a row:** the name the site's CSS
 * gives it, and what the portal draws with it. A theme must carry every
 * one; the portal's stylesheet uses no other.
 */
export const portalTokens = {
  "--scheme": "the colour scheme: light, dark, or both",
  "--ground": "the page's ground",
  "--text": "the text, and the one button's fill",
  "--muted": "quieter text",
  "--hairline": "rules and borders",
  "--wash": "a quiet panel",
  "--accent": "the one accent",
  "--font-sans": "the text's face",
  "--font-mono": "the face of figures standing alone, and the code",
  "--weight-regular": "the text's weight",
  "--weight-medium": "a label's weight",
  "--type-display-size": "the code's size",
  "--type-display-line": "the code's leading",
  "--type-display-tracking": "the code's tracking",
  "--type-title-size": "a page's title",
  "--type-title-line": "a title's leading",
  "--type-title-tracking": "a title's tracking",
  "--type-lead-size": "the line under a title",
  "--type-lead-line": "its leading",
  "--type-body-size": "the text",
  "--type-body-line": "the text's leading",
  "--type-label-size": "a label",
  "--type-label-line": "a label's leading",
  "--type-label-tracking": "a label's tracking",
  "--type-small-size": "the small print",
  "--type-small-line": "its leading",
  "--underline-offset": "a link's underline",
  "--measure-prose": "the longest line of text",
  "--space-1": "the smallest space",
  "--space-2": "a small space",
  "--space-3": "a space",
  "--space-4": "a space",
  "--space-6": "a space",
  "--space-8": "a wide space",
  "--space-12": "a wider space",
  "--space-16": "the widest space",
  "--margin": "the page's margin on a phone",
  "--column": "the column's width",
  "--rhythm": "the air between sections",
  "--hairline-width": "a rule's width",
  "--corner": "a corner's radius",
  "--stroke-focus": "the focus ring",
  "--focus-offset": "the focus ring's offset",
} as const;
export type PortalToken = keyof typeof portalTokens;
export const portalTokenNames = Object.keys(portalTokens) as [PortalToken, ...PortalToken[]];

/** A value safe to write into a stylesheet: nothing that could end a declaration or a block. */
const TokenValue = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^;{}<>\\]+$/, "a plain CSS value");

/**
 * One `@font-face` of the site's, as declarations. A `src` reaches only a
 * font file the portal serves from `portal/<slug>/fonts/`, or a local face.
 */
const FontFace = z
  .record(z.string().regex(/^[a-z-]+$/), TokenValue)
  .refine(
    (face) =>
      typeof face["font-family"] === "string" &&
      typeof face.src === "string" &&
      [...face.src.matchAll(/url\(([^)]*)\)/g)].every(([, url]) =>
        /^(['"])\/fonts\/[a-z0-9.-]+\.woff2\1$/.test(url ?? ""),
      ),
    "a font face with a family, whose files are the portal's /fonts/",
  );
export type FontFace = z.infer<typeof FontFace>;

export const Theme = z.object({
  /** Where the tokens were read from, and when: the console shows it. */
  source: z.string().trim().min(1).max(300),
  readOn: z.iso.date(),
  tokens: z.record(z.string(), TokenValue).superRefine((tokens, ctx) => {
    const missing = portalTokenNames.filter((name) => !(name in tokens));
    if (missing.length > 0)
      ctx.addIssue({ code: "custom", message: `missing ${missing.join(", ")}` });
  }),
  fonts: z.array(FontFace).max(12),
});
export type Theme = z.infer<typeof Theme>;

/** The declarations of one CSS block's body: `name: value` pairs, in order. */
const declarationsOf = (body: string): [string, string][] =>
  body
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.includes(":"))
    .map((part) => {
      const at = part.indexOf(":");
      return [
        part.slice(0, at).trim(),
        part
          .slice(at + 1)
          .replace(/\s+/g, " ")
          .trim(),
      ];
    });

/**
 * **A theme read from a site's stylesheet:** its first `:root` block's
 * custom properties, the ones the portal reads (`portalTokens`), and each
 * `@font-face`. Throws, naming them, when a token the portal needs is
 * missing.
 */
export const themeFromCss = (css: string, from: { source: string; readOn: string }): Theme => {
  const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1];
  if (root === undefined) throw new Error("the stylesheet has no :root block");
  const declared = new Map(declarationsOf(root));
  const tokens = Object.fromEntries(
    portalTokenNames.flatMap((name) => {
      const value = declared.get(name);
      return value === undefined ? [] : [[name, value]];
    }),
  );
  const fonts = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) =>
    Object.fromEntries(declarationsOf(body ?? "")),
  );
  return Theme.parse({ ...from, tokens, fonts });
};

/**
 * The theme of a project that has none: the browser's own system colours
 * and faces, light or dark as the device is. Plain, and never Piggy's.
 */
export const systemTheme: Theme = {
  source: "the browser's own colours and faces: this project has no theme yet",
  readOn: "2026-10-30",
  tokens: {
    "--scheme": "light dark",
    "--ground": "Canvas",
    "--text": "CanvasText",
    "--muted": "GrayText",
    "--hairline": "GrayText",
    "--wash": "Canvas",
    "--accent": "Highlight",
    "--font-sans": "system-ui, sans-serif",
    "--font-mono": "ui-monospace, monospace",
    "--weight-regular": "400",
    "--weight-medium": "500",
    "--type-display-size": "2.5rem",
    "--type-display-line": "1.1",
    "--type-display-tracking": "-0.02em",
    "--type-title-size": "2rem",
    "--type-title-line": "1.2",
    "--type-title-tracking": "-0.01em",
    "--type-lead-size": "1.25rem",
    "--type-lead-line": "1.45",
    "--type-body-size": "1rem",
    "--type-body-line": "1.6",
    "--type-label-size": "0.75rem",
    "--type-label-line": "1.4",
    "--type-label-tracking": "0.1em",
    "--type-small-size": "0.875rem",
    "--type-small-line": "1.5",
    "--underline-offset": "0.2em",
    "--measure-prose": "68ch",
    "--space-1": "0.25rem",
    "--space-2": "0.5rem",
    "--space-3": "0.75rem",
    "--space-4": "1rem",
    "--space-6": "1.5rem",
    "--space-8": "2rem",
    "--space-12": "3rem",
    "--space-16": "4rem",
    "--margin": "1.25rem",
    "--column": "40rem",
    "--rhythm": "4rem",
    "--hairline-width": "1px",
    "--corner": "4px",
    "--stroke-focus": "2px",
    "--focus-offset": "3px",
  },
  fonts: [],
};
