import { defineTool } from "@piggy/core";
import { askEach, queriesFor } from "@piggy/suggestions";
import { completeUrl, readSuggestions } from "./google.ts";
import { WebSuggestionsInput, WebSuggestionsOutput } from "./schema.ts";

export const webSuggestions = defineTool({
  id: "web-suggestions",
  version: 1,
  title: "Web suggestions",
  summary: "What Google suggests as people type one term, in one country and language, in order.",
  input: WebSuggestionsInput,
  output: WebSuggestionsOutput,
  prefill: (context) => ({ term: context.terms[0], country: context.countries[0] }),
  async run(input, ctx) {
    const queries = await askEach(queriesFor(input.term, input.expand), async (query) =>
      readSuggestions(await ctx.fetch(completeUrl(query, input), { signal: ctx.signal })),
    );
    ctx.log("suggested", {
      term: input.term,
      country: input.country,
      language: input.language,
      queries: queries.length,
    });
    return {
      term: input.term,
      country: input.country,
      language: input.language,
      fetchedAt: new Date().toISOString(),
      queries,
    };
  },
  recordings: async () => [
    (await import("../fixtures/complete-uv-index-us.json", { with: { type: "json" } })).default,
  ],
});
