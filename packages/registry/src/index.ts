import type { AnyTool } from "@piggy/core";
import { appStoreApp } from "@piggy/tool-appstore-app";
import { appStoreReviews } from "@piggy/tool-appstore-reviews";
import { appStoreSearch } from "@piggy/tool-appstore-search";
import { appStoreSuggestions } from "@piggy/tool-appstore-suggestions";
import { keywordField } from "@piggy/tool-keyword-field";
import { moments } from "@piggy/tool-moments";
import { webSuggestions } from "@piggy/tool-web-suggestions";

/**
 * The one list of tools. Adding a tool is its package plus one line here;
 * the api, the worker and the schedules read nothing else.
 */
export const tools: readonly AnyTool[] = [
  appStoreSearch,
  appStoreSuggestions,
  appStoreApp,
  appStoreReviews,
  webSuggestions,
  keywordField,
  moments,
];

const byId = new Map(tools.map((tool) => [tool.id, tool]));

export const getTool = (id: string): AnyTool | undefined => byId.get(id);
