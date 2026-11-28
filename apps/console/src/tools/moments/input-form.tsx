import type { StorefrontCode } from "@piggy/core";
import {
  knownTags,
  type LibraryKind,
  libraryKinds,
  MOMENTS_DAYS,
  MOMENTS_DAYS_MAX,
  type MomentsInput,
} from "@piggy/tool-moments";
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
import { useState } from "react";
import { Checks } from "../../components/checks.tsx";
import { Choice, countryOptions, type Option } from "../../components/choice.tsx";
import { issuesAt } from "../../lib/api.ts";
import { today } from "../../lib/format.ts";
import type { InputFormProps } from "../view.tsx";

/** What each kind is called on the form. */
const libraryKindLabels: Record<LibraryKind, string> = {
  holiday: "Public holidays",
  awareness: "Awareness days",
  sky: "Solstices and equinoxes",
};

const kindOptions: Option<LibraryKind>[] = libraryKinds.map((kind) => ({
  value: kind,
  label: libraryKindLabels[kind],
}));

export function InputForm({ prefill, pending, issues, onRun }: InputFormProps<MomentsInput>) {
  const [country, setCountry] = useState<StorefrontCode>(prefill.country ?? "us");
  const [from, setFrom] = useState(prefill.from ?? today());
  const [days, setDays] = useState(String(prefill.days ?? MOMENTS_DAYS));
  const [kinds, setKinds] = useState<LibraryKind[]>(prefill.kinds ?? [...libraryKinds]);
  const [tags, setTags] = useState<string[]>(prefill.tags ?? []);
  // A project's subjects the table does not know yet are still shown, ticked.
  const tagOptions = [...new Set([...knownTags, ...tags])].map((tag) => ({
    value: tag,
    label: tag,
  }));
  const at = (field: string) => issuesAt(issues, `input.${field}`);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onRun({ country, from, days: Number(days), kinds, tags });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-3">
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
          <Field data-invalid={at("from").length > 0}>
            <FieldLabel htmlFor="from">From</FieldLabel>
            <Input
              id="from"
              type="date"
              value={from}
              aria-invalid={at("from").length > 0}
              onChange={(event) => setFrom(event.target.value)}
            />
            <FieldError errors={at("from")} />
          </Field>
          <Field data-invalid={at("days").length > 0}>
            <FieldLabel htmlFor="days">Days</FieldLabel>
            <Input
              id="days"
              type="number"
              min={1}
              max={MOMENTS_DAYS_MAX}
              value={days}
              aria-invalid={at("days").length > 0}
              onChange={(event) => setDays(event.target.value)}
            />
            <FieldError errors={at("days")} />
          </Field>
        </div>
        <Checks id="kind" legend="Kinds" options={kindOptions} value={kinds} onChange={setKinds}>
          <FieldError errors={at("kinds")} />
        </Checks>
        <Checks id="tag" legend="Subjects" options={tagOptions} value={tags} onChange={setTags}>
          <FieldDescription>
            The awareness days and the sky about these. None ticked, every one. Holidays are about
            no subject, and always shown.
          </FieldDescription>
          <FieldError errors={at("tags")} />
        </Checks>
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
