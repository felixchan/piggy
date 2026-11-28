import { appStoreSuggestions } from "@piggy/tool-appstore-suggestions";
import { SuggestionsSummary } from "../../components/suggestions-result.tsx";
import { defineToolView } from "../view.tsx";
import { InputForm } from "./input-form.tsx";
import { ResultView } from "./result-view.tsx";
import { WatchInputsForm } from "./watch-inputs-form.tsx";

export const appStoreSuggestionsView = defineToolView(appStoreSuggestions, {
  InputForm,
  WatchInputsForm,
  ResultView,
  RunSummary: SuggestionsSummary,
});
