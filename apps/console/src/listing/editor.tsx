import { canonicalJson, type StorefrontCode } from "@piggy/core";
import {
  check,
  type Demand,
  exportText,
  type FieldId,
  fieldIds,
  fieldTable,
  ListingFields,
  lengthOf,
  score,
  textOf,
} from "@piggy/listing";
import { KeywordFieldOutput, keywordField } from "@piggy/tool-keyword-field";
import { Button } from "@piggy/ui/components/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@piggy/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { Textarea } from "@piggy/ui/components/textarea";
import { cn } from "@piggy/ui/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { PackageIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { CopyButton } from "../components/copy-button.tsx";
import { Section } from "../components/page.tsx";
import { api, issuesOf, type ListingVersion, type Project, read } from "../lib/api.ts";
import { counted, lines, number } from "../lib/format.ts";
import { settled } from "../lib/settled.ts";
import { Findings } from "./findings.tsx";
import { ScoreTable } from "./score-table.tsx";

/** How each field is edited: a line, or a box of `rows`; and what it asks for. */
const controls: Record<FieldId, { rows?: number; hint?: string }> = {
  name: {},
  subtitle: {},
  keywords: { hint: "Comma-separated, no space after a comma." },
  promotionalText: { rows: 3 },
  description: { rows: 10 },
  whatsNew: { rows: 4, hint: "Not shown for an app's first version." },
  screenshotCaptions: {
    rows: 5,
    hint: "One a line, in order: the words drawn on each picture. Not a store field.",
  },
};

/** The editor's text for each field: a list one line each. */
type Draft = Record<FieldId, string>;

const draftOf = (fields: ListingFields): Draft =>
  Object.fromEntries(fieldIds.map((id) => [id, textOf(fields, id)])) as Draft;

/** The draft as a version's fields: a list's blank lines dropped. */
const fieldsOf = (draft: Draft): ListingFields =>
  ListingFields.parse({ ...draft, screenshotCaptions: lines(draft.screenshotCaptions) });

/** "24 of 30 characters", in the danger token once past the limit; a list counts its lines. */
function Counter({ fields, id }: { fields: ListingFields; id: FieldId }) {
  const { limit } = fieldTable[id];
  const length = lengthOf(fields, id);
  if (!limit || length === null) {
    return <>{counted(fields.screenshotCaptions.length, "caption", "captions")}</>;
  }
  return (
    <span className={cn(length > limit.max && "text-destructive")}>
      {number(length)} of {number(limit.max)} {limit.unit}
    </span>
  );
}

/**
 * One listing's fields, edited from a saved version: each with its counter,
 * its findings beside it and a copy button, and the score's table beneath.
 * A save is always a new version.
 */
export function ListingEditor({
  slug,
  locale,
  project,
  base,
  next,
  demand,
  countries,
  scoredIn,
  onSaved,
}: {
  slug: string;
  locale: string;
  project: Project;
  /** The version edited from; none before the first. */
  base: ListingVersion | undefined;
  /** The number a save takes: after the listing's newest. */
  next: number;
  demand: Demand;
  countries: readonly StorefrontCode[];
  /** The countries the score is read in, ticked above its table. */
  scoredIn: ReactNode;
  onSaved: () => void;
}) {
  const saved = base?.fields ?? ListingFields.parse({});
  const [draft, setDraft] = useState(() => draftOf(saved));
  const [note, setNote] = useState("");
  const fields = fieldsOf(draft);
  const findings = check(fields, project.context);
  const scored = score(fields, demand);
  const unsaved = canonicalJson(fields) !== canonicalJson(saved);

  const pack = useMutation({
    mutationFn: async () => {
      const input = {
        title: fields.name,
        subtitle: fields.subtitle,
        terms: project.context.terms,
        appName: project.name,
      };
      const { run } = await read(
        api.runs.$post({ json: { toolId: keywordField.id, input, projectId: project.id } }),
      );
      const done = await settled(run.id);
      if (done.status !== "succeeded") throw new Error(done.error ?? "the run failed");
      return { run: done, output: KeywordFieldOutput.parse(done.output) };
    },
    onSuccess: ({ output }) => setDraft((was) => ({ ...was, keywords: output.field })),
  });
  const save = useMutation({
    mutationFn: () =>
      read(
        api.projects[":slug"].listings[":locale"].versions.$post({
          param: { slug, locale },
          json: { fields, note },
        }),
      ),
    onSuccess: onSaved,
  });
  const packIssues = issuesOf(pack.error);

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            {base ? `Editing from version ${base.number} (${base.state})` : "The first version"}
          </CardTitle>
          <CardAction>
            <CopyButton text={exportText(fields)} label="Copy for App Store Connect" />
          </CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {fieldIds.map((id) => {
            const { rows, hint } = controls[id];
            const at = findings.filter((finding) => finding.field === id);
            const control = {
              id,
              value: draft[id],
              "aria-invalid": at.length > 0,
              onChange: (event: { target: { value: string } }) =>
                setDraft((was) => ({ ...was, [id]: event.target.value })),
            };
            return (
              <div key={id} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_16rem]">
                <Field>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel htmlFor={id}>{fieldTable[id].label}</FieldLabel>
                    <span className="flex items-center gap-2">
                      {id === "keywords" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pack.isPending}
                          onClick={() => pack.mutate()}
                        >
                          {pack.isPending ? <Spinner /> : <PackageIcon />}
                          Pack the keywords
                        </Button>
                      )}
                      <CopyButton text={textOf(fields, id)} name={`Copy ${fieldTable[id].label}`} />
                    </span>
                  </div>
                  {rows ? <Textarea rows={rows} {...control} /> : <Input {...control} />}
                  <FieldDescription>
                    <Counter fields={fields} id={id} />
                    {hint && ` · ${hint}`}
                  </FieldDescription>
                  {id === "keywords" && pack.isSuccess && (
                    <FieldDescription>
                      Packed from the name, the subtitle and {project.name}'s terms:{" "}
                      {pack.data.output.coverage.filter((c) => c.covered).length} of{" "}
                      {counted(pack.data.output.coverage.length, "term", "terms")} covered.{" "}
                      <Link
                        to="/runs/$runId"
                        params={{ runId: pack.data.run.id }}
                        className="underline underline-offset-4"
                      >
                        The run
                      </Link>{" "}
                      is filed into {project.name}. Not saved yet.
                    </FieldDescription>
                  )}
                  {id === "keywords" && pack.isError && (
                    <p className="text-sm text-destructive">
                      {packIssues.length > 0
                        ? packIssues.map((issue) => `${issue.field}: ${issue.message}`).join("; ")
                        : pack.error.message}
                    </p>
                  )}
                </Field>
                <Findings findings={at} />
              </div>
            );
          })}
          <div className="flex flex-col gap-2 border-t pt-4 sm:flex-row sm:items-end">
            <Field className="flex-1">
              <FieldLabel htmlFor="note">Note</FieldLabel>
              <Input
                id="note"
                value={note}
                placeholder="What changed, and why"
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            <Button
              disabled={save.isPending || (!unsaved && base !== undefined)}
              onClick={() => save.mutate()}
            >
              {save.isPending && <Spinner />}
              Save as version {next}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            {unsaved
              ? "Unsaved changes. A save is a new version; the one edited from stays as it was."
              : "Nothing changed yet."}
          </p>
        </CardContent>
      </Card>
      <Section
        title={`Score: covers ${scored.covered} of ${counted(demand.terms.length, "term", "terms")}`}
      >
        {scoredIn}
        <ScoreTable score={scored} countries={countries} />
      </Section>
    </>
  );
}
