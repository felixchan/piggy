import { Hono } from "hono";
import type { Services } from "../services.ts";
import { unsubscribe, unsubscribeTarget } from "../work/outreach.ts";

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * One plain page, outside the console: no sign-in, nothing asked but the
 * one button. The browser's own colours, light or dark.
 */
const page = (title: string, line: string, button = "") => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1.5rem;line-height:1.5}h1{font-size:1.5rem;font-weight:600}button{font:inherit;font-weight:600;padding:.5rem 1.25rem;border-radius:.5rem;cursor:pointer}</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(line)}</p>
${button}</body>
</html>
`;

const unknown = page(
  "This link isn't one we made",
  "Nothing was changed. If you want no more email, reply STOP to the message.",
);

const done = (name: string) =>
  page(
    `You won't hear from ${name} again`,
    `Your address is off ${name}'s list for good. There's nothing more to do.`,
  );

/**
 * **Unsubscribe, `/u/:token`,** outside the owner's session. The token is a signed reference to the message.
 * - `GET` shows one plain page with one Unsubscribe button, and changes
 *   nothing, so a mail scanner that opens links unsubscribes no one. Once
 *   the address is suppressed, it says so instead.
 * - `POST` suppresses at once and answers 200: the page's button, or the
 *   one-click of the `List-Unsubscribe-Post` header (RFC 8058).
 * Both keep working for as long as Piggy keeps the message: never less
 * than the 30 days the law asks.
 */
export const unsubscribeRoutes = (services: Services) =>
  new Hono()
    .get("/:token", async (c) => {
      const target = await unsubscribeTarget(services, c.req.param("token"));
      if (!target) return c.html(unknown, 404);
      const { name } = target.project;
      return c.html(
        target.suppressed
          ? done(name)
          : page(
              `Unsubscribe from ${name}?`,
              `You won't get another email from ${name}.`,
              '<form method="post"><button type="submit">Unsubscribe</button></form>\n',
            ),
      );
    })
    .post("/:token", async (c) => {
      const unsubscribed = await unsubscribe(services, c.req.param("token"));
      if (!unsubscribed) return c.html(unknown, 404);
      services.log("unsubscribed", { project: unsubscribed.project.id });
      return c.html(done(unsubscribed.project.name));
    });
