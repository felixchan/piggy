import {
  DEFAULT_CURRENCY,
  type NewProject,
  type ProjectHue,
  projectHues,
  type StorefrontCode,
} from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { Textarea } from "@piggy/ui/components/textarea";
import { PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { type Issue, issuesAt } from "../lib/api.ts";
import { lines } from "../lib/format.ts";
import { Checks } from "./checks.tsx";
import { Choice, countryOptions } from "./choice.tsx";

const hueOptions = projectHues.map((hue) => ({
  value: hue,
  label: hue[0]?.toUpperCase() + hue.slice(1),
  hue,
}));

const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** A project's name, slug, hue and context: what it pre-fills in every tool. */
export function ProjectForm({
  initial,
  slugFixed,
  pending,
  issues,
  submitLabel,
  onSubmit,
}: {
  initial: NewProject;
  /** A project's slug is its address, fixed once made. */
  slugFixed: boolean;
  pending: boolean;
  issues: readonly Issue[];
  submitLabel: string;
  onSubmit: (project: NewProject) => void;
}) {
  const [name, setName] = useState(initial.name);
  const [slug, setSlug] = useState(initial.slug);
  const [slugTouched, setSlugTouched] = useState(slugFixed);
  const [hue, setHue] = useState<ProjectHue>(initial.hue);
  const [countries, setCountries] = useState<StorefrontCode[]>(initial.context.countries);
  const [appStoreId, setAppStoreId] = useState(initial.context.appStoreId ?? "");
  const [currency, setCurrency] = useState(initial.context.currency ?? DEFAULT_CURRENCY);
  // Each row keeps a key of its own while it is edited.
  const [competitors, setCompetitors] = useState(() =>
    initial.context.competitors.map((c) => ({ ...c, key: crypto.randomUUID() })),
  );
  const [terms, setTerms] = useState(initial.context.terms.join("\n"));
  const [momentTags, setMomentTags] = useState((initial.context.momentTags ?? []).join(", "));
  const at = (field: string) => issuesAt(issues, field);

  const edit = (key: string, patch: Partial<{ appStoreId: string; name: string }>) =>
    setCompetitors((list) => list.map((c) => (c.key === key ? { ...c, ...patch } : c)));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({
          name,
          slug,
          hue,
          context: {
            countries,
            appStoreId: appStoreId.trim() || undefined,
            competitors: competitors.map(({ appStoreId, name }) => ({ appStoreId, name })),
            terms: lines(terms),
            momentTags: lines(momentTags.replaceAll(",", "\n")),
            currency: currency.trim().toUpperCase() || undefined,
          },
        });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={at("name").length > 0}>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input
              id="name"
              value={name}
              aria-invalid={at("name").length > 0}
              onChange={(event) => {
                setName(event.target.value);
                if (!slugTouched) setSlug(slugOf(event.target.value));
              }}
            />
            <FieldError errors={at("name")} />
          </Field>
          <Field data-invalid={at("slug").length > 0}>
            <FieldLabel htmlFor="slug">Slug</FieldLabel>
            <Input
              id="slug"
              value={slug}
              disabled={slugFixed}
              aria-invalid={at("slug").length > 0}
              onChange={(event) => {
                setSlugTouched(true);
                setSlug(event.target.value);
              }}
            />
            <FieldDescription>Its address: ?project={slug || "…"}</FieldDescription>
            <FieldError errors={at("slug")} />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="hue">Hue</FieldLabel>
          <Choice
            id="hue"
            label="Hue"
            className="w-full sm:w-48"
            value={hue}
            options={hueOptions}
            onChange={setHue}
          />
        </Field>
        <Checks
          id="project-country"
          legend="Countries"
          options={countryOptions}
          value={countries}
          onChange={setCountries}
        >
          <FieldError errors={at("context.countries")} />
        </Checks>
        <Field data-invalid={at("context.appStoreId").length > 0}>
          <FieldLabel htmlFor="app-store-id">App Store id</FieldLabel>
          <Input
            id="app-store-id"
            inputMode="numeric"
            value={appStoreId}
            placeholder="Not in the store yet"
            aria-invalid={at("context.appStoreId").length > 0}
            onChange={(event) => setAppStoreId(event.target.value)}
          />
          <FieldError errors={at("context.appStoreId")} />
        </Field>
        <Field data-invalid={at("context.currency").length > 0}>
          <FieldLabel htmlFor="currency">Currency</FieldLabel>
          <Input
            id="currency"
            className="w-full sm:w-32"
            value={currency}
            placeholder={DEFAULT_CURRENCY}
            aria-invalid={at("context.currency").length > 0}
            onChange={(event) => setCurrency(event.target.value)}
          />
          <FieldDescription>
            ISO 4217, such as USD or EUR: the ledger's money and the creator program's are in it.
            Its sources must report in it; Piggy never converts.
          </FieldDescription>
          <FieldError errors={at("context.currency")} />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">Competitors</FieldLegend>
          {competitors.map((competitor) => (
            <div key={competitor.key} className="flex gap-2">
              <Input
                aria-label="Competitor's App Store id"
                inputMode="numeric"
                placeholder="App Store id"
                value={competitor.appStoreId}
                onChange={(event) => edit(competitor.key, { appStoreId: event.target.value })}
              />
              <Input
                aria-label="Competitor's name"
                placeholder="Name"
                value={competitor.name}
                onChange={(event) => edit(competitor.key, { name: event.target.value })}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remove"
                onClick={() =>
                  setCompetitors((list) => list.filter((c) => c.key !== competitor.key))
                }
              >
                <XIcon />
              </Button>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setCompetitors((list) => [
                  ...list,
                  { appStoreId: "", name: "", key: crypto.randomUUID() },
                ])
              }
            >
              <PlusIcon />
              Add a competitor
            </Button>
          </div>
          <FieldError errors={at("context.competitors")} />
        </FieldSet>
        <Field>
          <FieldLabel htmlFor="terms">Terms</FieldLabel>
          <Textarea
            id="terms"
            rows={6}
            value={terms}
            onChange={(event) => setTerms(event.target.value)}
          />
          <FieldDescription>One a line. Tools read the ones they need.</FieldDescription>
        </Field>
        <Field data-invalid={at("context.momentTags").length > 0}>
          <FieldLabel htmlFor="moment-tags">Moment tags</FieldLabel>
          <Input
            id="moment-tags"
            value={momentTags}
            placeholder="sun, skin, health"
            aria-invalid={at("context.momentTags").length > 0}
            onChange={(event) => setMomentTags(event.target.value)}
          />
          <FieldDescription>
            Comma-separated: the subjects whose awareness days it posts about. None, every one.
          </FieldDescription>
          <FieldError errors={at("context.momentTags")} />
        </Field>
        <Field orientation="horizontal">
          <Button type="submit" disabled={pending}>
            {pending && <Spinner />}
            {submitLabel}
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
