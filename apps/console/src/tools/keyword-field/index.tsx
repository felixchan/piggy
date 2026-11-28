import { keywordField } from "@piggy/tool-keyword-field";
import { defineToolView } from "../view.tsx";
import { InputForm } from "./input-form.tsx";
import { ResultView } from "./result-view.tsx";
import { RunSummary } from "./run-summary.tsx";
import { WatchInputsForm } from "./watch-inputs-form.tsx";

export const keywordFieldView = defineToolView(keywordField, {
  InputForm,
  WatchInputsForm,
  ResultView,
  RunSummary,
  // The listing it was packed for: its title.
  inputLabel: (input) => input.title,
});
