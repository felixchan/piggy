import { appStoreApp } from "@piggy/tool-appstore-app";
import { appStoreReviews } from "@piggy/tool-appstore-reviews";
import { appStoreSearch } from "@piggy/tool-appstore-search";
import { appStoreSuggestions } from "@piggy/tool-appstore-suggestions";
import { keywordField } from "@piggy/tool-keyword-field";
import { moments } from "@piggy/tool-moments";
import { webSuggestions } from "@piggy/tool-web-suggestions";
import { inputLine } from "../lib/format.ts";
import { appStoreAppView } from "./appstore-app/index.tsx";
import { appStoreReviewsView } from "./appstore-reviews/index.tsx";
import { appStoreSearchView } from "./appstore-search/index.tsx";
import { appStoreSuggestionsView } from "./appstore-suggestions/index.tsx";
import { keywordFieldView } from "./keyword-field/index.tsx";
import { momentsView } from "./moments/index.tsx";
import type { ToolView } from "./view.tsx";
import { webSuggestionsView } from "./web-suggestions/index.tsx";

/** Each tool's view module, by tool id: the console's side of the registry. */
const views: Record<string, ToolView> = {
  [appStoreSearch.id]: appStoreSearchView,
  [appStoreSuggestions.id]: appStoreSuggestionsView,
  [appStoreApp.id]: appStoreAppView,
  [appStoreReviews.id]: appStoreReviewsView,
  [webSuggestions.id]: webSuggestionsView,
  [keywordField.id]: keywordFieldView,
  [moments.id]: momentsView,
};

export const viewOf = (toolId: string): ToolView | undefined => views[toolId];

/** A run's input in one line, as its tool's view says it; any other run's by the shared `inputLine`. */
export const inputLabel = (toolId: string, input: unknown): string =>
  viewOf(toolId)?.label(input) ?? inputLine(input);
