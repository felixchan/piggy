import { type SuggestionsInput, suggestionsInputs } from "@piggy/tool-appstore-suggestions";
import { SuggestionsWatchFields } from "../../components/suggestions-form.tsx";
import type { WatchInputsFormProps } from "../view.tsx";

/** A list of terms and a set of countries; the watch runs their product. */
export function WatchInputsForm(props: WatchInputsFormProps<SuggestionsInput>) {
  return <SuggestionsWatchFields {...props} inputsOf={suggestionsInputs} asked="the store" />;
}
