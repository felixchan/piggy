import type { StorefrontCode } from "@piggy/core";
import { type SearchInput, searchInputs } from "@piggy/tool-appstore-search";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Textarea } from "@piggy/ui/components/textarea";
import { useEffect, useMemo, useState } from "react";
import { Checks } from "../../components/checks.tsx";
import { countryOptions } from "../../components/choice.tsx";
import { issuesAt } from "../../lib/api.ts";
import { lines } from "../../lib/format.ts";
import type { WatchInputsFormProps } from "../view.tsx";

/** A list of terms and a set of countries; the watch runs their product. */
export function WatchInputsForm({ prefill, issues, onChange }: WatchInputsFormProps<SearchInput>) {
  const [terms, setTerms] = useState(prefill.term ?? "");
  const [countries, setCountries] = useState<StorefrontCode[]>(
    prefill.country ? [prefill.country] : ["us"],
  );
  const [limit, setLimit] = useState(String(prefill.limit ?? 50));
  const inputs = useMemo(
    () => searchInputs(lines(terms), countries, Number(limit)),
    [terms, countries, limit],
  );
  const at = issuesAt(issues, "inputs");

  useEffect(() => onChange(inputs), [inputs, onChange]);

  return (
    <FieldGroup>
      <Field>
        <FieldLabel htmlFor="terms">Terms</FieldLabel>
        <Textarea
          id="terms"
          rows={5}
          value={terms}
          placeholder={"uv index\nsunscreen"}
          onChange={(event) => setTerms(event.target.value)}
        />
        <FieldDescription>One term a line.</FieldDescription>
      </Field>
      <Checks
        id="country"
        legend="Countries"
        options={countryOptions}
        value={countries}
        onChange={setCountries}
      />
      <Field>
        <FieldLabel htmlFor="watch-limit">Results per search</FieldLabel>
        <Input
          id="watch-limit"
          type="number"
          min={1}
          max={200}
          value={limit}
          onChange={(event) => setLimit(event.target.value)}
        />
        <FieldDescription>
          {inputs.length} {inputs.length === 1 ? "search" : "searches"} at each firing.
        </FieldDescription>
        <FieldError errors={at} />
      </Field>
    </FieldGroup>
  );
}
