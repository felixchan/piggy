import { type KeywordFieldInput, mustNotUse } from "@piggy/tool-keyword-field";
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
import { useState } from "react";
import { issuesAt } from "../../lib/api.ts";
import { lines } from "../../lib/format.ts";
import type { InputFormProps } from "../view.tsx";

/** The two store fields the words already live in, each up to 30 characters. */
const shown = [
  { field: "title", label: "Title", placeholder: "Tidewise: UV for Skin Aging" },
  { field: "subtitle", label: "Subtitle", placeholder: "Know when to wear sunscreen" },
] as const;

/** The package's own must-not-use words, as the form names them: "free". */
const alwaysOut = mustNotUse.map((row) => `"${row.word}"`).join(", ");

export function InputForm({ prefill, pending, issues, onRun }: InputFormProps<KeywordFieldInput>) {
  const [listing, setListing] = useState({
    title: prefill.title ?? "",
    subtitle: prefill.subtitle ?? "",
  });
  const [terms, setTerms] = useState((prefill.terms ?? []).join("\n"));
  const [appName, setAppName] = useState(prefill.appName ?? "");
  const [exclude, setExclude] = useState((prefill.exclude ?? []).join(", "));
  const at = (field: string) => issuesAt(issues, `input.${field}`);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onRun({
          ...listing,
          terms: lines(terms),
          appName: appName.trim() || undefined,
          exclude: lines(exclude.replaceAll(",", "\n")),
        });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          {shown.map(({ field, label, placeholder }) => (
            <Field key={field} data-invalid={at(field).length > 0}>
              <FieldLabel htmlFor={field}>{label}</FieldLabel>
              <Input
                id={field}
                value={listing[field]}
                placeholder={placeholder}
                aria-invalid={at(field).length > 0}
                onChange={(event) => setListing({ ...listing, [field]: event.target.value })}
              />
              <FieldDescription>{listing[field].length} of 30 characters.</FieldDescription>
              <FieldError errors={at(field)} />
            </Field>
          ))}
        </div>
        <Field data-invalid={at("terms").length > 0}>
          <FieldLabel htmlFor="terms">Terms</FieldLabel>
          <Textarea
            id="terms"
            rows={8}
            value={terms}
            placeholder={"uv index\nsunscreen reminder"}
            aria-invalid={at("terms").length > 0}
            onChange={(event) => setTerms(event.target.value)}
          />
          <FieldDescription>One term a line, the most wanted first.</FieldDescription>
          <FieldError errors={at("terms")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={at("appName").length > 0}>
            <FieldLabel htmlFor="app-name">App name</FieldLabel>
            <Input
              id="app-name"
              value={appName}
              placeholder="Tidewise"
              aria-invalid={at("appName").length > 0}
              onChange={(event) => setAppName(event.target.value)}
            />
            <FieldDescription>Optional. Never worth the room.</FieldDescription>
            <FieldError errors={at("appName")} />
          </Field>
          <Field data-invalid={at("exclude").length > 0}>
            <FieldLabel htmlFor="exclude">Words never to use</FieldLabel>
            <Input
              id="exclude"
              value={exclude}
              placeholder="uvlens, sunwise"
              aria-invalid={at("exclude").length > 0}
              onChange={(event) => setExclude(event.target.value)}
            />
            <FieldDescription>
              Comma-separated: other apps' names. Never used in any case: {alwaysOut}.
            </FieldDescription>
            <FieldError errors={at("exclude")} />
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
