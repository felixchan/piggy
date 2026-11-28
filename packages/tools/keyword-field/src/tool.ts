import { defineTool } from "@piggy/core";
import { pack } from "./pack.ts";
import { KeywordFieldInput, KeywordFieldOutput } from "./schema.ts";

/**
 * Pure arithmetic: it reads nothing outside. It is a run so that each
 * version of a listing's field is recorded and can be compared.
 */
export const keywordField = defineTool({
  id: "keyword-field",
  version: 1,
  title: "Keyword field",
  summary: "Packs the App Store's 100-character keyword field from a title, a subtitle and terms.",
  input: KeywordFieldInput,
  output: KeywordFieldOutput,
  prefill: (context) => ({ terms: context.terms }),
  async run(input, ctx) {
    const output = pack(input);
    ctx.log("packed", { length: output.length, words: output.included.length });
    return output;
  },
});
