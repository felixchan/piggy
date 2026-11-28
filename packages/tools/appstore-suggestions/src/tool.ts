import { defineTool } from "@piggy/core";
import { askEach, queriesFor } from "@piggy/suggestions";
import { hintsHeaders, hintsUrl, readHints } from "./apple.ts";
import { SuggestionsInput, SuggestionsOutput } from "./schema.ts";

export const appStoreSuggestions = defineTool({
  id: "appstore-suggestions",
  version: 1,
  title: "App Store suggestions",
  summary: "What the App Store suggests as people type one term in one country, in order.",
  input: SuggestionsInput,
  output: SuggestionsOutput,
  prefill: (context) => ({ term: context.terms[0], country: context.countries[0] }),
  async run(input, ctx) {
    const queries = await askEach(queriesFor(input.term, input.expand), async (query) => {
      const { hints } = await readHints(
        await ctx.fetch(hintsUrl(query), {
          headers: hintsHeaders(input.country),
          signal: ctx.signal,
        }),
      );
      return hints.map((hint) => hint.term);
    });
    ctx.log("suggested", { term: input.term, country: input.country, queries: queries.length });
    return {
      term: input.term,
      country: input.country,
      fetchedAt: new Date().toISOString(),
      queries,
    };
  },
  recordings: async () => [
    (await import("../fixtures/hints-uv-us.json", { with: { type: "json" } })).default,
    (await import("../fixtures/hints-uv-index-us.json", { with: { type: "json" } })).default,
  ],
});
