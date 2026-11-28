import { moments } from "@piggy/tool-moments";
import { country } from "../../lib/format.ts";
import { defineToolView } from "../view.tsx";
import { InputForm } from "./input-form.tsx";
import { ResultView } from "./result-view.tsx";
import { RunSummary } from "./run-summary.tsx";
import { WatchInputsForm } from "./watch-inputs-form.tsx";

export const momentsView = defineToolView(moments, {
  InputForm,
  WatchInputsForm,
  ResultView,
  RunSummary,
  // The country and the window it read.
  inputLabel: (input) => `${country(input.country)} · ${input.days} days from ${input.from}`,
});
