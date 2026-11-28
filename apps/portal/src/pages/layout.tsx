import type { Theme } from "@piggy/core";
import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { encode } from "uqr";

/** The theme as the page's own variables, and its font faces: values the theme row was checked to hold. */
export const themeCss = (theme: Theme): string =>
  [
    `:root{${Object.entries(theme.tokens)
      .map(([name, value]) => `${name}:${value}`)
      .join(";")}}`,
    ...theme.fonts.map(
      (face) =>
        `@font-face{${Object.entries(face)
          .map(([name, value]) => `${name}:${value}`)
          .join(";")}}`,
    ),
  ].join("\n");

export interface Frame {
  /** The app's name: the portal speaks only in it. */
  app: string;
  theme: Theme;
  /** The app's mark, as SVG drawn in the text's colour; none, and the name stands alone. */
  mark: string | undefined;
  /** Where the brand links: the creators' home; none on a code page, where it stands alone. */
  home: string | null;
  /** The footer's line: who provides the offer, or the app. */
  provider: string;
}

/**
 * **Every page's frame**, in the app's look and never Piggy's: the
 * theme's variables, the portal's one stylesheet, the app's mark and
 * name, the page, and a quiet footer. Every page works with scripts off;
 * a page may add one small script of the portal's own, as an enhancement
 * (the code chooser's live check).
 */
export function Layout({
  frame,
  title,
  children,
  script,
  nav,
}: {
  frame: Frame;
  title: string;
  children: Child;
  /** One of the portal's own scripts, by its path, deferred: never needed for the page to work. */
  script?: string;
  nav?: Child;
}) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="same-origin" />
        <title>{`${title} · ${frame.app}`}</title>
        <style>{raw(themeCss(frame.theme))}</style>
        <link rel="stylesheet" href="/portal.css" />
        {script && <script src={script} defer />}
      </head>
      <body>
        <a class="skip" href="#main">
          Skip to the page
        </a>
        <header class="frame header">
          {frame.home === null ? (
            <span class="brand">
              {frame.mark && <span class="mark">{raw(frame.mark)}</span>}
              <span class="wordmark">{frame.app}</span>
            </span>
          ) : (
            <a class="brand" href={frame.home}>
              {frame.mark && <span class="mark">{raw(frame.mark)}</span>}
              <span class="wordmark">{frame.app}</span>
            </a>
          )}
          {nav}
        </header>
        <main id="main" class="frame">
          {children}
        </main>
        <footer class="frame footer">
          <p>{frame.provider}</p>
        </footer>
      </body>
    </html>
  );
}

/** A page's title and the line under it. */
export function Heading({ label, title, lead }: { label?: string; title: string; lead?: Child }) {
  return (
    <div class="heading">
      {label && <p class="label">{label}</p>}
      <h1>{title}</h1>
      {lead && <p class="lead">{lead}</p>}
    </div>
  );
}

/**
 * A QR code of a text, as SVG from `uqr`'s encoding: the text's colour on
 * the ground, so it scans from the screen and prints as it is.
 */
export function Qr({ text, label }: { text: string; label: string }) {
  const { size, data } = encode(text, { ecc: "M", border: 2 });
  const modules = data
    .flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])))
    .join("");
  return (
    <svg
      class="qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={label}
      shape-rendering="crispEdges"
    >
      <rect class="qr-ground" width={size} height={size} />
      <path class="qr-module" d={modules} />
    </svg>
  );
}
