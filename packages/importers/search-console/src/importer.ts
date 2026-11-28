import { searchConsole } from "@piggy/connector-search-console";
import { defineImporter, lastDays } from "@piggy/core";
import { factsOf } from "./facts.ts";
import { searchAnalytics } from "./google.ts";
import { askedMetrics, questions } from "./questions.ts";

/** Why the importer waits: the connection names no property. */
export const NO_SITE = "This project has no Search Console property yet.";

/**
 * Search Console's Search Analytics, into the ledger's `web.*` facts: how
 * often Google showed each page of the site, by country, how often it was
 * clicked and at what average position; and the same by query. The last
 * 10 days again, each time: Google's latest days settle late, and `final`
 * leaves them out until they do.
 */
export const searchConsoleImporter = defineImporter(searchConsole, {
  title: "Search Console",
  metrics: askedMetrics,
  events: [],
  /** Search Console reports no money. */
  currencies: [],
  window: lastDays(10),
  ready: (settings) => settings.siteUrl !== "" || NO_SITE,
  async *run(window, ctx) {
    const google = searchAnalytics(ctx);
    for (const question of questions) {
      const read = { question: question.name, pages: 0, rows: 0, facts: 0 };
      for await (const page of google.pages(question, window)) {
        read.pages += 1;
        read.rows += page.length;
        for (const row of page) {
          const facts = factsOf(question, row, window);
          read.facts += facts.length;
          yield* facts;
        }
      }
      ctx.log("query read", read);
    }
  },
  recordings: async () => (await import("./recordings.ts")).recordings(),
});
