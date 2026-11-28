import type { StorefrontCode } from "@piggy/core";
import type { SearchInput } from "@piggy/tool-appstore-search";
import { Button } from "@piggy/ui/components/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { useState } from "react";
import { Choice, countryOptions } from "../../components/choice.tsx";
import { issuesAt } from "../../lib/api.ts";
import type { InputFormProps } from "../view.tsx";

export function InputForm({ prefill, pending, issues, onRun }: InputFormProps<SearchInput>) {
  const [term, setTerm] = useState(prefill.term ?? "");
  const [country, setCountry] = useState<StorefrontCode>(prefill.country ?? "us");
  const [limit, setLimit] = useState(String(prefill.limit ?? 50));
  const at = (field: string) => issuesAt(issues, `input.${field}`);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onRun({ term, country, limit: Number(limit) });
      }}
    >
      <FieldGroup>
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
        <div className="grid gap-4 sm:grid-cols-2">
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
          <Field data-invalid={at("limit").length > 0}>
            <FieldLabel htmlFor="limit">Results</FieldLabel>
            <Input
              id="limit"
              type="number"
              min={1}
              max={200}
              value={limit}
              aria-invalid={at("limit").length > 0}
              onChange={(event) => setLimit(event.target.value)}
            />
            <FieldError errors={at("limit")} />
          </Field>
        </div>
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
