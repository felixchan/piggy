import { countryOfAlpha3, type ImportWindow, type LedgerRow } from "@piggy/core";
import { type Row, SearchAnalyticsResponseError } from "./google.ts";
import { dimensionsOf, measures, type Question } from "./questions.ts";

/**
 * One row's facts, one per measure, on the row's day. Its keys come in the
 * question's order: the day (Pacific Time, the metric's zone), the
 * question's own dimension, and the country, whose alpha-3 code becomes the
 * storefront's (a country not in core's table keeps its code). A row whose
 * keys don't fit, or whose day is outside the window, is refused: it would
 * be a misread reply, never a fact.
 */
export const factsOf = (question: Question, row: Row, window: ImportWindow): LedgerRow[] => {
  const [day, value, country] = row.keys;
  if (row.keys.length !== dimensionsOf(question).length || !day || !value || !country) {
    throw new SearchAnalyticsResponseError(
      `A row of the ${question.name} has keys ${JSON.stringify(row.keys)}, not ${dimensionsOf(question).join(", ")}`,
    );
  }
  if (day < window.from || day > window.until) {
    throw new SearchAnalyticsResponseError(
      `A row of the ${question.name} is for ${day}, outside ${window.from} to ${window.until}`,
    );
  }
  const dims = { [question.by]: value, country: countryOfAlpha3(country) };
  return measures.map((measure) => ({
    kind: "fact",
    metric: question.metrics[measure],
    day,
    dims,
    value: row[measure],
  }));
};
