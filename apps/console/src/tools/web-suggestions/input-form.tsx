import type { LanguageCode, WebSuggestionsInput } from "@piggy/tool-web-suggestions";
import { useState } from "react";
import { SuggestionsInputForm } from "../../components/suggestions-form.tsx";
import { issuesAt } from "../../lib/api.ts";
import type { InputFormProps } from "../view.tsx";
import { LanguageField } from "./language-field.tsx";

export function InputForm({ onRun, ...props }: InputFormProps<WebSuggestionsInput>) {
  const [language, setLanguage] = useState<LanguageCode>(props.prefill.language ?? "en");
  return (
    <SuggestionsInputForm {...props} onRun={(ask) => onRun({ ...ask, language })}>
      <LanguageField
        value={language}
        onChange={setLanguage}
        issues={issuesAt(props.issues, "input.language")}
      />
    </SuggestionsInputForm>
  );
}
