import { appStoreReviews } from "@piggy/tool-appstore-reviews";
import { AppInputForm, AppsWatchForm } from "../../components/app-inputs.tsx";
import { defineToolView } from "../view.tsx";
import { ResultView } from "./result-view.tsx";
import { RunSummary } from "./run-summary.tsx";

export const appStoreReviewsView = defineToolView(appStoreReviews, {
  InputForm: AppInputForm,
  WatchInputsForm: (props) => <AppsWatchForm {...props} each={["review page", "review pages"]} />,
  ResultView,
  RunSummary,
  readsHistory: true,
});
