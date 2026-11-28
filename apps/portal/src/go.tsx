import { type CodeStatus, freePeriods, portalUrl, Word } from "@piggy/creators";
import { portal } from "@piggy/db";
import { Hono } from "hono";
import { type Device, deviceOf } from "./device.ts";
import { frameOf, providerOf } from "./frame.ts";
import { limitKey, over, windowOf } from "./limits.ts";
import { playUrl, redeemUrl } from "./links.ts";
import { type CodeAction, CodePage, NotFound, TermsPage } from "./pages/go.tsx";
import type { PortalServices } from "./services.ts";
import type { Site } from "./site.ts";
import { termsLines } from "./terms.ts";

/** What a sub-app of the portal is given with each request: the site its host is. */
export interface SiteEnv {
  Bindings: { site: Site; address: string };
}

/** A creator's word, from a path, any case; undefined when it can't be one. */
const wordOf = (text: string) => {
  const word = Word.safeParse(text);
  return word.success && word.data.length > 0 ? word.data : undefined;
};

const NOT_YET = "This offer isn't open yet. Come back soon.";
const ENDED = "This offer has ended.";

/**
 * **Why a creator's word isn't live, in plain words, by their code:** one
 * still to be made isn't open yet; one switched off, or a creator with no
 * deal running, has ended. An active code inside an offer not yet active
 * isn't open yet either.
 */
const notLiveLines: Record<CodeStatus | "none", string> = {
  waiting: NOT_YET,
  making: NOT_YET,
  failed: NOT_YET,
  active: NOT_YET,
  deactivating: ENDED,
  ended: ENDED,
  none: ENDED,
};

/**
 * **The go host**: each creator's code page by
 * their word, the offer's full terms, and the app's word check. An iPhone
 * is sent to Apple's redeem screen with the creator's word, their custom
 * code inside the program's offer. Every page carries Apple's terms and
 * the word in plain text; nothing says Piggy.
 */
export const goRoutes = (services: PortalServices) => {
  const { db, files, now } = services;

  /** A creator's word, their code, and what the code page says of it. */
  const read = async (site: Site, text: string) => {
    const word = wordOf(text);
    const creator =
      word === undefined ? undefined : await portal.creatorByWord(db, site.project.id, word);
    if (!creator?.word) return undefined;
    const found = await portal.codeOf(db, creator.id);
    const terms = termsLines({
      territories: site.program.territories,
      provider: providerOf(services, site),
    });
    return {
      creator,
      word: creator.word,
      live: found?.live ?? false,
      deal: found?.deal,
      notLive: found?.live ? null : notLiveLines[found?.code?.status ?? "none"],
      terms,
    };
  };

  /** The button, by the phone. */
  const actionOf = (site: Site, phone: Device, word: string): CodeAction => {
    const appStoreId = site.project.context.appStoreId;
    const rows: { [D in Device]: () => Extract<CodeAction, { device: D }> } = {
      ios: () => ({
        device: "ios",
        href: appStoreId === undefined ? null : redeemUrl(appStoreId, word),
      }),
      android: () => ({
        device: "android",
        href:
          site.program.androidPackage === null ? null : playUrl(site.program.androidPackage, word),
      }),
      computer: () => ({
        device: "computer",
        pageUrl: portalUrl(site.host, `/${word.toLowerCase()}`),
      }),
    };
    return rows[phone]();
  };

  return new Hono<SiteEnv>()
    .get("/terms", (c) => {
      const terms = files.terms(c.env.site.project.slug);
      const frame = frameOf(services, c.env.site);
      if (!terms) return c.html(<NotFound frame={frame} />, 404);
      return c.html(<TermsPage frame={frame} body={terms.body} />);
    })
    .get("/api/word/:word", async (c) => {
      c.header("cache-control", "no-store");
      const key = limitKey("wordCheck", services.networkOf(c.env.address));
      const count = await portal.count(db, key, windowOf("wordCheck", now()), now());
      if (over("wordCheck", count)) {
        return c.json({ error: "too many checks; try again in an hour" as const }, 429);
      }
      const found = await read(c.env.site, c.req.param("word"));
      if (!found?.live) return c.json({ live: false as const });
      return c.json({ live: true as const, offerTag: c.env.site.program.androidOfferTag });
    })
    .get("/:word", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const found = await read(site, c.req.param("word"));
      if (!found) return c.html(<NotFound frame={frame} />, 404);
      const period = found.deal ? freePeriods[found.deal.freePeriod].title : null;
      return c.html(
        <CodePage
          frame={frame}
          creatorName={found.creator.name}
          word={found.word}
          offer={
            period === null
              ? `${site.project.name}, from ${found.creator.name}`
              : `${period} of ${site.project.name}, free`
          }
          who="For new subscribers. Then it renews at the usual price unless you cancel."
          action={
            found.live ? actionOf(site, deviceOf(c.req.header("user-agent")), found.word) : null
          }
          notLive={found.notLive}
          terms={found.terms}
        />,
      );
    })
    .get("/", (c) => c.html(<NotFound frame={frameOf(services, c.env.site)} />, 404));
};
