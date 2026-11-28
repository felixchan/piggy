import {
  type ChangeKind,
  changeKinds,
  type Dimension,
  EXPERIMENT_DAYS,
  EXPERIMENT_SETTLE,
  type ExperimentRate,
  experimentRates,
  type NewChange,
  type NewExperiment,
} from "@piggy/core";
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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Choice, type Option } from "../components/choice.tsx";
import { api, issuesAt, issuesOf, read } from "../lib/api.ts";
import { filterPlaceholders, kindTitles, rateTitles } from "../lib/changes.ts";
import { dimensionTitles, today } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";

const kindOptions = changeKinds.map((kind) => ({ value: kind, label: kindTitles[kind] }));
const rateOptions = experimentRates.map((rate) => ({ value: rate, label: rateTitles[rate] }));
const NO_FILTER = "none";

/** Add a change: its day, its kind, its title and a note. */
export function NewChangeForm({ slug, onDone }: { slug: string; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [day, setDay] = useState(today());
  const [kind, setKind] = useState<ChangeKind>("listing");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const add = useMutation({
    mutationFn: (json: NewChange) =>
      read(api.projects[":slug"].changes.$post({ param: { slug }, json })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queries.changes(slug).queryKey });
      onDone();
    },
  });
  const at = (field: string) => issuesAt(issuesOf(add.error), field);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate({ day, kind, title, note });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-[10rem_12rem_1fr]">
          <Field data-invalid={at("day").length > 0}>
            <FieldLabel htmlFor="change-day">Day</FieldLabel>
            <Input
              id="change-day"
              type="date"
              value={day}
              aria-invalid={at("day").length > 0}
              onChange={(event) => setDay(event.target.value)}
            />
            <FieldError errors={at("day")} />
          </Field>
          <Field>
            <FieldLabel htmlFor="change-kind">Kind</FieldLabel>
            <Choice
              id="change-kind"
              label="Kind"
              value={kind}
              options={kindOptions}
              onChange={setKind}
            />
          </Field>
          <Field data-invalid={at("title").length > 0}>
            <FieldLabel htmlFor="change-title">Title</FieldLabel>
            <Input
              id="change-title"
              value={title}
              placeholder="New screenshots: the UV chart first"
              aria-invalid={at("title").length > 0}
              onChange={(event) => setTitle(event.target.value)}
            />
            <FieldError errors={at("title")} />
          </Field>
        </div>
        <Field data-invalid={at("note").length > 0}>
          <FieldLabel htmlFor="change-note">Note</FieldLabel>
          <Input
            id="change-note"
            value={note}
            aria-invalid={at("note").length > 0}
            onChange={(event) => setNote(event.target.value)}
          />
          <FieldError errors={at("note")} />
        </Field>
        <Field orientation="horizontal">
          <Button type="submit" disabled={add.isPending || title.trim() === ""}>
            {add.isPending && <Spinner />}
            Add the change
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}

/**
 * Ask a question of one change: a sentence, the rate it should move, the
 * days a side and those left out, and optionally one dimension's value.
 */
export function AskForm({
  slug,
  changeId,
  filters,
  onDone,
}: {
  slug: string;
  changeId: string;
  /** The dimensions each rate can be read in one value of. */
  filters: Record<ExperimentRate, Dimension[]>;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [question, setQuestion] = useState("");
  const [rate, setRate] = useState<ExperimentRate>("downloads");
  const [days, setDays] = useState(String(EXPERIMENT_DAYS.default));
  const [settle, setSettle] = useState(String(EXPERIMENT_SETTLE.default));
  const [dim, setDim] = useState<Dimension | typeof NO_FILTER>(NO_FILTER);
  const [value, setValue] = useState("");
  const ask = useMutation({
    mutationFn: (json: NewExperiment) =>
      read(
        api.projects[":slug"].changes[":id"].experiments.$post({
          param: { slug, id: changeId },
          json,
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queries.changes(slug).queryKey });
      onDone();
    },
  });
  const at = (field: string) => issuesAt(issuesOf(ask.error), field);
  const offered = filters[rate];
  const filterOptions: Option<Dimension | typeof NO_FILTER>[] = [
    { value: NO_FILTER, label: "Everything" },
    ...offered.map((d) => ({ value: d, label: `One ${dimensionTitles[d].toLowerCase()}` })),
  ];
  const chosen = dim !== NO_FILTER && offered.includes(dim) ? dim : null;

  return (
    <form
      aria-label="Ask a question"
      onSubmit={(event) => {
        event.preventDefault();
        ask.mutate({
          question,
          rate,
          days: Number(days),
          settle: Number(settle),
          filter: chosen ? { dim: chosen, value } : null,
        });
      }}
    >
      <FieldGroup>
        <Field data-invalid={at("question").length > 0}>
          <FieldLabel htmlFor={`question-${changeId}`}>Question</FieldLabel>
          <Input
            id={`question-${changeId}`}
            value={question}
            placeholder="Does the new subtitle turn more page views into downloads?"
            aria-invalid={at("question").length > 0}
            onChange={(event) => setQuestion(event.target.value)}
          />
          <FieldError errors={at("question")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-[1fr_7rem_7rem]">
          <Field>
            <FieldLabel htmlFor={`rate-${changeId}`}>The rate it should move</FieldLabel>
            <Choice
              id={`rate-${changeId}`}
              label="Rate"
              value={rate}
              options={rateOptions}
              onChange={setRate}
            />
          </Field>
          <Field data-invalid={at("days").length > 0}>
            <FieldLabel htmlFor={`days-${changeId}`}>Days a side</FieldLabel>
            <Input
              id={`days-${changeId}`}
              type="number"
              min={EXPERIMENT_DAYS.min}
              max={EXPERIMENT_DAYS.max}
              value={days}
              aria-invalid={at("days").length > 0}
              onChange={(event) => setDays(event.target.value)}
            />
            <FieldError errors={at("days")} />
          </Field>
          <Field data-invalid={at("settle").length > 0}>
            <FieldLabel htmlFor={`settle-${changeId}`}>Days left out</FieldLabel>
            <Input
              id={`settle-${changeId}`}
              type="number"
              min={EXPERIMENT_SETTLE.min}
              max={EXPERIMENT_SETTLE.max}
              value={settle}
              aria-invalid={at("settle").length > 0}
              onChange={(event) => setSettle(event.target.value)}
            />
            <FieldError errors={at("settle")} />
          </Field>
        </div>
        <FieldDescription>
          The days left out start on the change's own day, while the store picks it up.
        </FieldDescription>
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <Field>
            <FieldLabel htmlFor={`filter-${changeId}`}>Read in</FieldLabel>
            <Choice
              id={`filter-${changeId}`}
              label="Read in"
              value={chosen ?? NO_FILTER}
              options={filterOptions}
              onChange={setDim}
            />
          </Field>
          {chosen && (
            <Field data-invalid={at("filter").length > 0}>
              <FieldLabel htmlFor={`value-${changeId}`}>{dimensionTitles[chosen]}</FieldLabel>
              <Input
                id={`value-${changeId}`}
                value={value}
                placeholder={filterPlaceholders[chosen]}
                aria-invalid={at("filter").length > 0}
                onChange={(event) => setValue(event.target.value)}
              />
              <FieldError errors={at("filter")} />
            </Field>
          )}
        </div>
        <Field orientation="horizontal">
          <Button type="submit" disabled={ask.isPending || question.trim() === ""}>
            {ask.isPending && <Spinner />}
            Ask
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
