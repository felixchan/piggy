import { defineTool } from "@piggy/core";
import { MomentsInput, MomentsOutput } from "./schema.ts";

/**
 * Arithmetic: it reads nothing outside. The holidays are a maintained
 * library's, the awareness days a table's, the sky an ephemeris's. It is a
 * run so that each calendar asked for is kept.
 */
export const moments = defineTool({
  id: "moments",
  version: 1,
  title: "Moments",
  summary:
    "The days worth a post in one country: public holidays, awareness days and the seasons, each with the day its post should be ready.",
  input: MomentsInput,
  output: MomentsOutput,
  prefill: (context) => ({ country: context.countries[0], tags: context.momentTags }),
  async run(input, ctx) {
    // Loaded when it runs: the two libraries stay out of the console, which binds its view to this tool.
    const { calendar } = await import("./calendar.ts");
    const output = calendar(input);
    ctx.log("read the calendar", { country: input.country, moments: output.moments.length });
    return output;
  },
});
