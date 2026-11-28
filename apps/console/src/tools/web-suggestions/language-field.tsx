import { type LanguageCode, languages } from "@piggy/tool-web-suggestions";
import { Field, FieldError, FieldLabel } from "@piggy/ui/components/field";
import { Choice, type Option } from "../../components/choice.tsx";
import type { Issue } from "../../lib/api.ts";

const languageOptions: readonly Option<LanguageCode>[] = languages.map((l) => ({
  value: l.code,
  label: l.name,
}));

/** The language Google is asked in, shared by the run and the watch forms. */
export function LanguageField({
  value,
  onChange,
  issues = [],
}: {
  value: LanguageCode;
  onChange: (value: LanguageCode) => void;
  /** A watch's refusals show once, under its count, so it passes none here. */
  issues?: Issue[];
}) {
  return (
    <Field data-invalid={issues.length > 0}>
      <FieldLabel htmlFor="language">Language</FieldLabel>
      <Choice
        id="language"
        label="Language"
        className="w-full"
        value={value}
        options={languageOptions}
        onChange={onChange}
      />
      <FieldError errors={issues} />
    </Field>
  );
}
