import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { Hono } from "hono";
import { chooseCodeScript } from "./choose-code.ts";
import { creatorRoutes } from "./creators.tsx";
import { goRoutes } from "./go.tsx";
import { CODE_SCRIPT_PATH } from "./pages/creators.tsx";
import { type PortalServices, portalCss } from "./services.ts";
import { hostOf, siteAt } from "./site.ts";

/** The visitor's address: Caddy's `X-Forwarded-For` on the box, the socket's on the Mac. */
const addressOf = (c: Context): string => {
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
};

/** A font file's type, by its extension: the theme's faces are woff2. */
const FONT_TYPE = "font/woff2";

/**
 * **The portal, one app for every project, chosen by the request's host:**
 * a host a program names as its `go_host` answers the code
 * pages, as its `creators_host` the creators' sign-in, agreement and home;
 * any other host a plain 404. Both carry the portal's one stylesheet, the
 * code chooser's small script, and the theme's font files. A form posted from another origin is refused.
 */
export const createPortal = (services: PortalServices) => {
  const sides = { go: goRoutes(services), creators: creatorRoutes(services) };
  return new Hono()
    .onError((error, c) => {
      services.log("portal request failed", { method: c.req.method, path: c.req.path, error });
      return c.text("Something went wrong. Try again in a minute.", 500);
    })
    .get("/portal.css", (c) => {
      c.header("cache-control", "public, max-age=300");
      return c.body(portalCss, 200, { "content-type": "text/css; charset=utf-8" });
    })
    .get(CODE_SCRIPT_PATH, (c) => {
      c.header("cache-control", "public, max-age=300");
      return c.body(chooseCodeScript, 200, { "content-type": "text/javascript; charset=utf-8" });
    })
    .all("*", async (c) => {
      const host = hostOf(c.req.raw);
      const site = host === null ? undefined : await siteAt(services.db, host);
      if (!site) return c.text("Not found", 404);
      const fonts = /^\/fonts\/([a-z0-9.-]+)$/.exec(c.req.path);
      if (fonts && c.req.method === "GET") {
        const bytes = services.files.font(site.project.slug, fonts[1] ?? "");
        if (!bytes) return c.text("Not found", 404);
        return c.body(new Uint8Array(bytes), 200, {
          "content-type": FONT_TYPE,
          "cache-control": "public, max-age=31536000, immutable",
        });
      }
      const origin = c.req.header("origin");
      if (c.req.method === "POST" && origin !== undefined && origin !== site.origin) {
        return c.text("Forbidden", 403);
      }
      return sides[site.side].fetch(c.req.raw, { site, address: addressOf(c) });
    });
};
