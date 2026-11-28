import type { StorefrontCode } from "@piggy/core";
import {
  type LanguageCode,
  type WebSuggestionsInput,
  webSuggestionsInputs,
} from "@piggy/tool-web-suggestions";
import { useCallback, useState } from "react";
import { SuggestionsWatchFields } from "../../components/suggestions-form.tsx";
import type { WatchInputsFormProps } from "../view.tsx";
import { LanguageField } from "./language-field.tsx";

/** A list of terms and a set of countries, in one language; the watch runs their product. */
export function WatchInputsForm(props: WatchInputsFormProps<WebSuggestionsInput>) {
  const [language, setLanguage] = useState<LanguageCode>(props.prefill.language ?? "en");
  const inputsOf = useCallback(
    (terms: string[], countries: StorefrontCode[], expand: boolean) =>
      webSuggestionsInputs(terms, countries, { language, expand }),
    [language],
  );
  return (
    <SuggestionsWatchFields {...props} inputsOf={inputsOf} asked="Google">
      <LanguageField value={language} onChange={setLanguage} />
    </SuggestionsWatchFields>
  );
}
