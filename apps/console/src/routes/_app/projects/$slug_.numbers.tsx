import type { Day } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Input } from "@piggy/ui/components/input";
import { Label } from "@piggy/ui/components/label";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Switch } from "@piggy/ui/components/switch";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { FlagIcon } from "lucide-react";
import { Choice } from "../../../components/choice.tsx";
import { Page } from "../../../components/page.tsx";
import {
  cohortAnchors,
  defaultGrain,
  grains,
  NumbersSearch,
  windowLengths,
  windowOf,
} from "../../../lib/numbers.ts";
import { queries } from "../../../lib/queries.ts";
import { OverTimeSection } from "../../../numbers/over-time.tsx";
import {
  FreshnessSection,
  FunnelSection,
  SubscriptionsSection,
} from "../../../numbers/summary-sections.tsx";
import { CampaignsSection, CohortsSection } from "../../../numbers/tables.tsx";

export const Route = createFileRoute("/_app/projects/$slug_/numbers")({
  validateSearch: NumbersSearch,
  component: Numbers,
});

const DATES = "dates";
const windowOptions = [
  ...windowLengths.map((length) => ({ value: length, label: `Last ${length} days` })),
  { value: DATES, label: "Two dates" },
] as const;
const grainOptions = grains.map((grain) => ({
  value: grain,
  label: { day: "By day", week: "By week", month: "By month" }[grain],
}));
const anchorOptions = cohortAnchors.map((anchor) => ({
  value: anchor,
  label: { trial_started: "From trial started", first_paid: "From first paid" }[anchor],
}));

/**
 * One project's numbers over one window: where each source stands, the
 * funnel, subscriptions at the window's end, any metric over time, the
 * cohorts and the campaigns. Its state is all in the search params.
 */
function Numbers() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const go = (next: Partial<NumbersSearch>) =>
    navigate({ search: (prev) => ({ ...prev, ...next }), replace: true });

  const window = windowOf(search, new Date());
  const grain = search.grain ?? defaultGrain.series;
  const cohortGrain = search.cohortGrain ?? defaultGrain.cohorts;
  const anchor = search.cohort ?? "trial_started";
  const metric = search.metric ?? "store.page_views";
  const byDates = search.from !== undefined && search.until !== undefined;
  const showChanges = search.changes ?? true;
  const { data: project } = useQuery(queries.project(slug));
  const { data: changes } = useQuery(queries.changes(slug));
  const { data: summary } = useQuery(
    queries.summary(slug, {
      ...window,
      grain: cohortGrain,
      cohort: anchor,
      sandbox: search.sandbox ? "true" : "false",
    }),
  );

  const title = (
    <span className="flex items-center gap-2">
      {project && <ProjectDot hue={project.hue} className="size-3" />}
      {project?.name ?? slug} · Numbers
    </span>
  );
  const pickDay = (key: "from" | "until") => (event: { target: { value: string } }) =>
    event.target.value && go({ [key]: event.target.value as Day, window: undefined });

  return (
    <Page
      title={title}
      description="The six questions of one window, each number with how it was made beside it."
      actions={
        <>
          <Choice
            label="Window"
            value={byDates ? DATES : (search.window ?? "28")}
            options={windowOptions}
            onChange={(next) =>
              next === DATES
                ? go({ window: undefined, from: window.from, until: window.until })
                : go({ window: next, from: undefined, until: undefined })
            }
          />
          {byDates && (
            <>
              <Input
                type="date"
                aria-label="From"
                className="w-36"
                value={window.from}
                max={window.until}
                onChange={pickDay("from")}
              />
              <Input
                type="date"
                aria-label="Until"
                className="w-36"
                value={window.until}
                min={window.from}
                onChange={pickDay("until")}
              />
            </>
          )}
          <Choice
            label="Grain"
            value={grain}
            options={grainOptions}
            onChange={(next) => go({ grain: next })}
          />
          <Label className="gap-2 text-sm font-normal">
            <Switch
              checked={search.sandbox ?? false}
              onCheckedChange={(on) => go({ sandbox: on || undefined })}
            />
            Count sandbox
          </Label>
          <Label className="gap-2 text-sm font-normal">
            <Switch
              checked={showChanges}
              onCheckedChange={(on) => go({ changes: on ? undefined : false })}
            />
            Show changes
          </Label>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/changes" params={{ slug }} />}
          >
            <FlagIcon />
            Changes
          </Button>
        </>
      }
    >
      {!summary ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <FreshnessSection slug={slug} summary={summary} />
          <FunnelSection slug={slug} summary={summary} />
          <SubscriptionsSection slug={slug} summary={summary} />
          <OverTimeSection
            currency={summary.currency}
            slug={slug}
            window={window}
            grain={grain}
            metric={metric}
            by={search.by ?? null}
            changes={showChanges ? (changes?.changes ?? []) : []}
            onMetric={(next) => go({ metric: next, by: undefined })}
            onBy={(next) => go({ by: next ?? undefined })}
            waiting={
              summary.freshness.every((source) => source.lastImport === null)
                ? summary.freshness.map((source) => source.title)
                : []
            }
          />
          <CohortsSection
            slug={slug}
            summary={summary}
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Choice
                  label="Cohort grain"
                  value={cohortGrain}
                  options={grainOptions}
                  onChange={(next) => go({ cohortGrain: next })}
                />
                <Choice
                  label="Cohorts from"
                  value={anchor}
                  options={anchorOptions}
                  onChange={(next) => go({ cohort: next })}
                />
              </div>
            }
          />
          <CampaignsSection slug={slug} summary={summary} />
        </>
      )}
    </Page>
  );
}
