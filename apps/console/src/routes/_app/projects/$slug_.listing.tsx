import type { StorefrontCode } from "@piggy/core";
import { diff, Locale, score } from "@piggy/listing";
import { Button } from "@piggy/ui/components/button";
import { Field, FieldError, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Checks } from "../../../components/checks.tsx";
import { Choice, countryOptions } from "../../../components/choice.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { api, issuesAt, issuesOf, type ListingPage, type Project, read } from "../../../lib/api.ts";
import { queries } from "../../../lib/queries.ts";
import { Comparison } from "../../../listing/comparison.tsx";
import { ListingEditor } from "../../../listing/editor.tsx";
import { VersionsTable } from "../../../listing/versions-table.tsx";

/**
 * The page's place in the URL: the localization, the version edited from
 * (the newest when left out), and the two versions compared.
 */
const ListingSearch = z.object({
  locale: Locale.optional().catch(undefined),
  version: z.uuid().optional().catch(undefined),
  compare: z.array(z.uuid()).max(2).optional().catch(undefined),
});
type ListingSearch = z.infer<typeof ListingSearch>;

export const Route = createFileRoute("/_app/projects/$slug_/listing")({
  validateSearch: ListingSearch,
  component: Listing,
});

/** A new localization: its code, scored in its own region until others are ticked. */
function AddLocalization({ slug, onAdded }: { slug: string; onAdded: (locale: string) => void }) {
  const queryClient = useQueryClient();
  const [locale, setLocale] = useState("");
  const add = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].listings.$post({ param: { slug }, json: { locale } })),
    onSuccess: async ({ listing }) => {
      await queryClient.invalidateQueries({ queryKey: queries.listings(slug).queryKey });
      setLocale("");
      onAdded(listing.locale);
    },
  });
  const issues = issuesAt(issuesOf(add.error), "locale");
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
    >
      <Field data-invalid={issues.length > 0} className="sm:max-w-48">
        <FieldLabel htmlFor="new-locale">Localization</FieldLabel>
        <Input
          id="new-locale"
          value={locale}
          placeholder="en-GB"
          aria-invalid={issues.length > 0}
          onChange={(event) => setLocale(event.target.value)}
        />
        <FieldError errors={issues} />
      </Field>
      <Button type="submit" variant="outline" disabled={add.isPending || locale === ""}>
        Add a localization
      </Button>
    </form>
  );
}

/** One localization: the editor and its score, the versions, and two of them compared. */
function Localization({
  slug,
  project,
  page,
  search,
}: {
  slug: string;
  project: Project;
  page: ListingPage;
  search: ListingSearch;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: Route.fullPath });
  const { listing, versions, demand } = page;
  const { locale } = listing;
  const param = { slug, locale };
  const reread = () =>
    queryClient.invalidateQueries({ queryKey: queries.listing(slug, locale).queryKey });
  const go = (next: Partial<ListingSearch>) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });

  const tick = useMutation({
    mutationFn: (countries: StorefrontCode[]) =>
      read(api.projects[":slug"].listings[":locale"].$patch({ param, json: { countries } })),
    onSuccess: reread,
  });
  const markLive = useMutation({
    mutationFn: (id: string) =>
      read(
        api.projects[":slug"].listings[":locale"].versions[":id"].$patch({
          param: { ...param, id },
          json: { state: "live" },
        }),
      ),
    onSuccess: reread,
  });

  const base = versions.find((v) => v.id === search.version) ?? versions[0];
  const picked = search.compare ?? [];
  const [a, b] = versions
    .filter((v) => picked.includes(v.id))
    .toSorted((x, y) => x.number - y.number);
  const exported = (id: string) => async () =>
    (
      await api.projects[":slug"].listings[":locale"].versions[":id"].export.$get({
        param: { ...param, id },
      })
    ).text();

  return (
    <>
      <ListingEditor
        key={`${locale}:${base?.id ?? "new"}`}
        slug={slug}
        locale={locale}
        project={project}
        base={base}
        next={(versions[0]?.number ?? 0) + 1}
        demand={demand}
        countries={listing.countries}
        scoredIn={
          <Checks
            id="scored-in"
            legend="Scored in"
            options={countryOptions}
            value={listing.countries}
            onChange={(countries) => tick.mutate(countries)}
          />
        }
        onSaved={async () => {
          await reread();
          go({ version: undefined });
        }}
      />
      <Section title="Versions">
        <VersionsTable
          empty="No versions yet: the first save makes one."
          rows={versions.map((version) => ({
            version,
            covered: score(version.fields, demand).covered,
            of: demand.terms.length,
            editing: version.id === base?.id,
            picked: picked.includes(version.id),
            pick: (on) =>
              go({
                compare: on
                  ? [...picked, version.id].slice(-2)
                  : picked.filter((id) => id !== version.id),
              }),
            edit: () => go({ version: version.id }),
            markLive: () => markLive.mutate(version.id),
            marking: markLive.isPending,
            exported: exported(version.id),
          }))}
        />
      </Section>
      <Section title={a && b ? `Version ${a.number} and version ${b.number}` : "Compare"}>
        {a && b ? (
          <Comparison a={a} b={b} diff={diff(a.fields, b.fields, demand)} />
        ) : (
          <p className="text-sm text-muted-foreground">Pick two versions above to compare them.</p>
        )}
      </Section>
    </>
  );
}

function Listing() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: project } = useQuery(queries.project(slug));
  const { data: listings } = useQuery(queries.listings(slug));
  const locale = search.locale ?? listings?.[0]?.locale;
  const { data: page } = useQuery({
    ...queries.listing(slug, locale ?? ""),
    enabled: locale !== undefined,
  });
  const choose = (next: string) =>
    navigate({
      search: (prev) => ({ ...prev, locale: next, version: undefined, compare: undefined }),
    });

  if (!project || !listings) return <Page title="Listing">{<Skeleton className="h-40" />}</Page>;

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <ProjectDot hue={project.hue} className="size-3" />
          {project.name} · Listing
        </span>
      }
      description="The App Store page as data: each change a version, checked against Apple's limits and scored against the term board."
      actions={
        locale && (
          <Choice
            label="Localization"
            value={locale}
            options={listings.map((l) => ({ value: l.locale, label: l.locale }))}
            onChange={choose}
          />
        )
      }
    >
      {locale === undefined ? (
        <p className="text-sm text-muted-foreground">
          No localization yet: add the first, such as en-US.
        </p>
      ) : page ? (
        <Localization key={locale} slug={slug} project={project} page={page} search={search} />
      ) : (
        <Skeleton className="h-40" />
      )}
      <Section title="Another localization">
        <AddLocalization slug={slug} onAdded={choose} />
      </Section>
    </Page>
  );
}
