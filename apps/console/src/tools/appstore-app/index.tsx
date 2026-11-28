import { appStoreApp } from "@piggy/tool-appstore-app";
import { AppInputForm, AppsWatchForm } from "../../components/app-inputs.tsx";
import { defineToolView } from "../view.tsx";
import { ResultView } from "./result-view.tsx";
import { RunSummary } from "./run-summary.tsx";

export const appStoreAppView = defineToolView(appStoreApp, {
  InputForm: AppInputForm,
  WatchInputsForm: (props) => <AppsWatchForm {...props} each={["listing", "listings"]} />,
  ResultView,
  RunSummary,
});
