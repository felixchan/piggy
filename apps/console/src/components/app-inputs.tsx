import type { StorefrontCode } from "@piggy/core";
import { appInputs } from "@piggy/tool-appstore-app";
import { Button } from "@piggy/ui/components/button";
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
import { useEffect, useMemo, useState } from "react";
import { issuesAt } from "../lib/api.ts";
import { useCompetitors } from "../lib/competitors.ts";
import { counted, lines } from "../lib/format.ts";
import type { InputFormProps, WatchInputsFormProps } from "../tools/view.tsx";
import { Checks } from "./checks.tsx";
import { Choice, countryOptions } from "./choice.tsx";

/** What a tool about one app in one country asks: the listing's, the reviews'. */
type AppInput = { appId: string; country: StorefrontCode };

/** One app id and one country. */
export function AppInputForm({ prefill, pending, issues, onRun }: InputFormProps<AppInput>) {
  const [appId, setAppId] = useState(prefill.appId ?? "");
  const [country, setCountry] = useState<StorefrontCode>(prefill.country ?? "us");
  const at = (field: string) => issuesAt(issues, `input.${field}`);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onRun({ appId: appId.trim(), country });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={at("appId").length > 0}>
            <FieldLabel htmlFor="app-id">App id</FieldLabel>
            <Input
              id="app-id"
              inputMode="numeric"
              className="font-mono"
              value={appId}
              placeholder="1060878359"
              aria-invalid={at("appId").length > 0}
              onChange={(event) => setAppId(event.target.value)}
            />
            <FieldDescription>The number after "id" in the app's store address.</FieldDescription>
            <FieldError errors={at("appId")} />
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

/**
 * Apps picked from the chosen project's competitors, or typed, and a set of
 * countries; the watch runs their product. `each` names what one input
 * fetches, singular and plural.
 */
export function AppsWatchForm({
  prefill,
  issues,
  onChange,
  each: [one, many],
}: WatchInputsFormProps<AppInput> & { each: [string, string] }) {
  const competitors = useCompetitors()?.competitors ?? [];
  const [picked, setPicked] = useState(competitors.map((c) => c.appStoreId));
  const [typed, setTyped] = useState(competitors.length > 0 ? "" : (prefill.appId ?? ""));
  const [countries, setCountries] = useState<StorefrontCode[]>(
    prefill.country ? [prefill.country] : ["us"],
  );
  const inputs = useMemo(
    () => appInputs([...new Set([...picked, ...lines(typed)])], countries),
    [picked, typed, countries],
  );
  const at = issuesAt(issues, "inputs");

  useEffect(() => onChange(inputs), [inputs, onChange]);

  return (
    <FieldGroup>
      {competitors.length > 0 && (
        <Checks
          id="competitor"
          legend="Competitors"
          options={competitors.map((c) => ({ value: c.appStoreId, label: c.name }))}
          value={picked}
          onChange={setPicked}
        />
      )}
      <Field>
        <FieldLabel htmlFor="app-ids">
          {competitors.length > 0 ? "Other app ids" : "App ids"}
        </FieldLabel>
        <Textarea
          id="app-ids"
          rows={3}
          className="font-mono"
          value={typed}
          placeholder={"1060878359\n1100568288"}
          onChange={(event) => setTyped(event.target.value)}
        />
        <FieldDescription>One app id a line.</FieldDescription>
      </Field>
      <Checks
        id="country"
        legend="Countries"
        options={countryOptions}
        value={countries}
        onChange={setCountries}
      >
        <FieldDescription>{counted(inputs.length, one, many)} at each firing.</FieldDescription>
        <FieldError errors={at} />
      </Checks>
    </FieldGroup>
  );
}
