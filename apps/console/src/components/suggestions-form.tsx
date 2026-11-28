import type { StorefrontCode } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Checkbox } from "@piggy/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { Textarea } from "@piggy/ui/components/textarea";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { issuesAt } from "../lib/api.ts";
import { lines, number } from "../lib/format.ts";
import type { InputFormProps, WatchInputsFormProps } from "../tools/view.tsx";
import { Checks } from "./checks.tsx";
import { Choice, countryOptions } from "./choice.tsx";

/** What every suggestions tool asks: a term, in a country, perhaps expanded a to z. */
export interface SuggestionsAsk {
  term: string;
  country: StorefrontCode;
  expand: boolean;
}

/** The long-tail toggle, shared by the run and the watch forms. */
function ExpandField({
  id,
  checked,
  onChange,
}: {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <div className="flex flex-col gap-1">
        <FieldLabel htmlFor={id}>Expand a to z</FieldLabel>
        <FieldDescription>
          Also asks the term with each letter after it: 27 queries in all, for the long tail.
        </FieldDescription>
      </div>
    </Field>
  );
}

/**
 * A suggestions tool's run form: the term, the country and the toggle.
 * A tool's own fields come in as `children`, beside the country.
 */
export function SuggestionsInputForm({
  prefill,
  pending,
  issues,
  onRun,
  children,
}: InputFormProps<SuggestionsAsk> & { children?: ReactNode }) {
  const [term, setTerm] = useState(prefill.term ?? "");
  const [country, setCountry] = useState<StorefrontCode>(prefill.country ?? "us");
  const [expand, setExpand] = useState(prefill.expand ?? false);
  const at = (field: string) => issuesAt(issues, `input.${field}`);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onRun({ term, country, expand });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={at("term").length > 0}>
            <FieldLabel htmlFor="term">Term</FieldLabel>
            <Input
              id="term"
              value={term}
              placeholder="uv index"
              aria-invalid={at("term").length > 0}
              onChange={(event) => setTerm(event.target.value)}
            />
            <FieldError errors={at("term")} />
          </Field>
          <Field data-invalid={at("country").length > 0}>
            <FieldLabel htmlFor="country">Country</FieldLabel>
            <Choice
              id="country"
              label="Country"
              className="w-full"
              value={country}
              options={countryOptions}
              onChange={setCountry}
            />
            <FieldError errors={at("country")} />
          </Field>
          {children}
        </div>
        <ExpandField id="expand" checked={expand} onChange={setExpand} />
        <Field orientation="horizontal">
          <Button type="submit" disabled={pending}>
            {pending && <Spinner />}
            Run
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}

/**
 * A suggestions tool's watch form: a list of terms and a set of countries,
 * whose product the watch runs. `inputsOf` makes the tool's own inputs, so
 * a tool's extra fields (in `children`) reach every one; it must keep its
 * identity between renders. `asked` names who the queries go to.
 */
export function SuggestionsWatchFields<I extends SuggestionsAsk>({
  prefill,
  issues,
  onChange,
  inputsOf,
  asked,
  children,
}: WatchInputsFormProps<I> & {
  inputsOf: (terms: string[], countries: StorefrontCode[], expand: boolean) => I[];
  asked: string;
  children?: ReactNode;
}) {
  const [terms, setTerms] = useState(prefill.term ?? "");
  const [countries, setCountries] = useState<StorefrontCode[]>(
    prefill.country ? [prefill.country] : ["us"],
  );
  const [expand, setExpand] = useState(prefill.expand ?? false);
  const inputs = useMemo(
    () => inputsOf(lines(terms), countries, expand),
    [inputsOf, terms, countries, expand],
  );
  const queries = inputs.length * (expand ? 27 : 1);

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
      {children}
      <ExpandField id="watch-expand" checked={expand} onChange={setExpand} />
      <Field>
        <FieldDescription>
          {inputs.length} {inputs.length === 1 ? "run" : "runs"} at each firing, {number(queries)}{" "}
          {queries === 1 ? "query" : "queries"} to {asked}.
        </FieldDescription>
        <FieldError errors={issuesAt(issues, "inputs")} />
      </Field>
    </FieldGroup>
  );
}
