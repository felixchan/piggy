import type { SuggestionsInput } from "@piggy/tool-appstore-suggestions";
import { SuggestionsInputForm } from "../../components/suggestions-form.tsx";
import type { InputFormProps } from "../view.tsx";

export function InputForm(props: InputFormProps<SuggestionsInput>) {
  return <SuggestionsInputForm {...props} />;
}
