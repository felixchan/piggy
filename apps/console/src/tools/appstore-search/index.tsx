import { appStoreSearch } from "@piggy/tool-appstore-search";
import { defineToolView } from "../view.tsx";
import { InputForm } from "./input-form.tsx";
import { ResultView } from "./result-view.tsx";
import { RunSummary } from "./run-summary.tsx";
import { WatchInputsForm } from "./watch-inputs-form.tsx";

export const appStoreSearchView = defineToolView(appStoreSearch, {
  InputForm,
  WatchInputsForm,
  ResultView,
  RunSummary,
});
