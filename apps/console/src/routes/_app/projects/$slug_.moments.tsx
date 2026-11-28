import { Storefront, type StorefrontCode } from "@piggy/core";
import {
  filterMoments,
  MOMENT_LEAD_MAX,
  MOMENTS_DAYS,
  MomentKind,
  momentKinds,
  type NewMoment,
} from "@piggy/tool-moments";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { CalendarArrowDownIcon, PlusIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Checks } from "../../../components/checks.tsx";
import { Choice, type Option } from "../../../components/choice.tsx";
import { kindLabels, MomentList } from "../../../components/moment-list.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { api, issuesAt, issuesOf, type OwnDateInfo, read } from "../../../lib/api.ts";
import { country, shortDay, today } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";

const ALL = "all";

/** The country and the kind it is narrowed to live in the URL; left out, all. */
const MomentsSearch = z.object({
  country: z
    .union([Storefront, z.literal(ALL)])
    .optional()
    .catch(undefined),
  kind: z
    .union([MomentKind, z.literal(ALL)])
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute("/_app/projects/$slug_/moments")({
  validateSearch: MomentsSearch,
  component: Moments,
});

const kindOptions: Option<string>[] = [
  { value: ALL, label: "All kinds" },
  ...momentKinds.map((kind) => ({ value: kind, label: kindLabels[kind] })),
];

/** A filter's value as the api and the list take it: "all" is no filter. */
const chosen = <V extends string>(value: V | typeof ALL | undefined) =>
  value === ALL ? undefined : value;

/** Add a date: its name, countries, days, lead and note, into the project's table. */
function NewDateForm({
  slug,
  countries,
  onDone,
}: {
  slug: string;
  countries: readonly StorefrontCode[];
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [ticked, setTicked] = useState<StorefrontCode[]>([...countries]);
  const [date, setDate] = useState("");
  const [until, setUntil] = useState("");
  const [lead, setLead] = useState("14");
  const [note, setNote] = useState("");
  const add = useMutation({
    mutationFn: (json: NewMoment) =>
      read(api.projects[":slug"].moments.$post({ param: { slug }, json })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["projects", slug, "moments"] });
      onDone();
    },
  });
  const at = (field: string) => issuesAt(issuesOf(add.error), field);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate({
          name,
          countries: ticked,
          date,
          until: until || undefined,
          leadDays: Number(lead),
          note,
        });
      }}
    >
      <FieldGroup>
        <Field data-invalid={at("name").length > 0}>
          <FieldLabel htmlFor="moment-name">Name</FieldLabel>
          <Input
            id="moment-name"
            value={name}
            placeholder="First UV-season day, Sydney"
            aria-invalid={at("name").length > 0}
            onChange={(event) => setName(event.target.value)}
          />
          <FieldError errors={at("name")} />
        </Field>
        <Checks
          id="moment-country"
          legend="Countries"
          options={countries.map((code) => ({ value: code, label: country(code) }))}
          value={ticked}
          onChange={setTicked}
        >
          <FieldError errors={at("countries")} />
        </Checks>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field data-invalid={at("date").length > 0}>
            <FieldLabel htmlFor="moment-date">Date</FieldLabel>
            <Input
              id="moment-date"
              type="date"
              value={date}
              aria-invalid={at("date").length > 0}
              onChange={(event) => setDate(event.target.value)}
            />
            <FieldError errors={at("date")} />
          </Field>
          <Field data-invalid={at("until").length > 0}>
            <FieldLabel htmlFor="moment-until">Last day</FieldLabel>
            <Input
              id="moment-until"
              type="date"
              value={until}
              aria-invalid={at("until").length > 0}
              onChange={(event) => setUntil(event.target.value)}
            />
            <FieldDescription>Optional, for more than one day.</FieldDescription>
            <FieldError errors={at("until")} />
          </Field>
          <Field data-invalid={at("leadDays").length > 0}>
            <FieldLabel htmlFor="moment-lead">Days ahead</FieldLabel>
            <Input
              id="moment-lead"
              type="number"
              min={0}
              max={MOMENT_LEAD_MAX}
              value={lead}
              aria-invalid={at("leadDays").length > 0}
              onChange={(event) => setLead(event.target.value)}
            />
            <FieldDescription>When the post should be ready.</FieldDescription>
            <FieldError errors={at("leadDays")} />
          </Field>
        </div>
        <Field data-invalid={at("note").length > 0}>
          <FieldLabel htmlFor="moment-note">Note</FieldLabel>
          <Input
            id="moment-note"
            value={note}
            aria-invalid={at("note").length > 0}
            onChange={(event) => setNote(event.target.value)}
          />
          <FieldError errors={at("note")} />
        </Field>
        <Field orientation="horizontal">
          <Button type="submit" disabled={add.isPending}>
            {add.isPending && <Spinner />}
            Add the date
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}

/** One of the project's own dates, with a way to remove it. */
function OwnDateRow({ slug, own }: { slug: string; own: OwnDateInfo }) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].moments[":id"].$delete({ param: { slug, id: own.id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["projects", slug, "moments"] }),
  });
  return (
    <li aria-label={own.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm">
      <span className="text-muted-foreground tabular-nums">
        {own.until ? `${shortDay(own.date)} – ${shortDay(own.until)}` : shortDay(own.date)}
      </span>
      <span className="font-medium">{own.name}</span>
      <span className="font-mono text-xs text-muted-foreground">{own.countries.join(" · ")}</span>
      <span className="text-muted-foreground">{own.leadDays} days ahead</span>
      {own.note && <span className="text-muted-foreground">{own.note}</span>}
      <Button
        className="ml-auto"
        variant="ghost"
        size="sm"
        disabled={remove.isPending}
        onClick={() => {
          if (window.confirm(`Remove "${own.name}"?`)) remove.mutate();
        }}
      >
        Remove
      </Button>
    </li>
  );
}

function Moments() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [adding, setAdding] = useState(false);
  const from = today();
  const { data: project } = useQuery(queries.project(slug));
  const { data: page } = useQuery(queries.moments(slug, from));

  if (!project || !page) return <Page title="Moments">{<Skeleton className="h-40" />}</Page>;

  const filter = { country: chosen(search.country), kind: chosen(search.kind) };
  const shown = filterMoments(page.moments, filter);
  const countryOptions: Option<string>[] = [
    { value: ALL, label: "All countries" },
    ...project.context.countries.map((code) => ({ value: code, label: country(code) })),
  ];
  const ics = `/api/projects/${slug}/moments.ics?${new URLSearchParams({
    from,
    ...(filter.country && { country: filter.country }),
    ...(filter.kind && { kind: filter.kind }),
  })}`;

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <ProjectDot hue={project.hue} className="size-3" />
          {project.name} · Moments
        </span>
      }
      description="The days worth a post in its countries: public holidays, awareness days on its subjects, the seasons, and its own dates. Each says when its post should be ready."
      actions={
        <>
          <Button variant="outline" render={<a href={ics} download />}>
            <CalendarArrowDownIcon />
            Export .ics
          </Button>
          <Button onClick={() => setAdding(true)} disabled={adding}>
            <PlusIcon />
            Add a date
          </Button>
        </>
      }
    >
      {adding && (
        <Section title="Add a date">
          <Card className="max-w-2xl">
            <CardContent>
              <NewDateForm
                slug={slug}
                countries={project.context.countries}
                onDone={() => setAdding(false)}
              />
            </CardContent>
          </Card>
        </Section>
      )}
      <Section
        title={`The next ${MOMENTS_DAYS} days`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Choice
              label="Country"
              value={search.country ?? ALL}
              options={countryOptions}
              onChange={(value) =>
                navigate({
                  search: (prev) => ({
                    ...prev,
                    country: MomentsSearch.shape.country.parse(value),
                  }),
                  replace: true,
                })
              }
            />
            <Choice
              label="Kind"
              value={search.kind ?? ALL}
              options={kindOptions}
              onChange={(value) =>
                navigate({
                  search: (prev) => ({ ...prev, kind: MomentsSearch.shape.kind.parse(value) }),
                  replace: true,
                })
              }
            />
          </div>
        }
      >
        <MomentList
          moments={shown}
          today={from}
          empty="No moments here: choose another country or kind."
        />
      </Section>
      <Section title="Its own dates">
        {page.dates.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet: add one by hand. A date worked out from data, such as the first day of UV
            season in a city, waits for a sitting that has the data.
          </p>
        ) : (
          <ul aria-label="Its own dates" className="divide-y rounded-lg border">
            {page.dates.map((own) => (
              <OwnDateRow key={own.id} slug={slug} own={own} />
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}
