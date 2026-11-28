import { cn } from "@piggy/ui/lib/utils";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { type Columns, DataTable } from "../components/data-table.tsx";
import { Section } from "../components/page.tsx";
import type { Summary } from "../lib/api.ts";
import { dayLabel, number } from "../lib/format.ts";
import { tokenAnchor } from "../lib/links.ts";
import { asMoney, asPercent, shadeOf } from "../lib/numbers.ts";
import { ConnectionsLink, Defined, EmptyLine, neverImported, RatioText } from "./parts.tsx";

type CohortsHeld = Extract<Summary["cohorts"], { held: true }>;
type CohortRow = CohortsHeld["cohorts"][number];

/** One cell: the share subscribed, shaded by it, its fraction on hover, marked when too few. */
function CohortCell({
  period,
  currency,
}: {
  period: CohortRow["periods"][number] | undefined;
  currency: string;
}) {
  if (!period) return null;
  const { subscribed, revenuePerMember } = period;
  const share = subscribed.value ?? 0;
  const fraction = `${number(subscribed.numerator)} of ${number(subscribed.denominator)} subscribed`;
  const revenue =
    revenuePerMember.value === null
      ? ""
      : `, ${asMoney(revenuePerMember.value, currency)} a member`;
  return (
    <span
      title={`${fraction}${revenue}${subscribed.tooFew ? " (too few to read)" : ""}`}
      className={cn(
        "block rounded-sm px-1.5 py-0.5 text-right tabular-nums",
        shadeOf(share),
        subscribed.tooFew && "text-muted-foreground underline decoration-dotted",
      )}
    >
      {subscribed.value === null ? "–" : asPercent(subscribed.value)}
    </span>
  );
}

const cohortColumns = (periods: number, currency: string): Columns<CohortRow> => [
  {
    id: "cohort",
    header: "Cohort",
    meta: { pinned: true },
    cell: ({ row }) => <span className="whitespace-nowrap">{dayLabel(row.original.cohort)}</span>,
  },
  { id: "size", header: "Size", cell: ({ row }) => number(row.original.size) },
  ...Array.from({ length: periods }, (_, period) => ({
    id: `period-${period}`,
    header: String(period),
    cell: ({ row }: { row: { original: CohortRow } }) => (
      <CohortCell period={row.original.periods[period]} currency={currency} />
    ),
  })),
];

/** The cohorts: one row per cohort, one column per period. Or the one line of what they wait for. */
export function CohortsSection({
  slug,
  summary,
  actions,
}: {
  slug: string;
  summary: Summary;
  actions: ReactNode;
}) {
  const { cohorts, definitions } = summary;
  return (
    <Section title="Cohorts" actions={cohorts.held && actions}>
      {cohorts.held ? (
        <>
          <DataTable
            columns={cohortColumns(
              Math.max(0, ...cohorts.cohorts.map((c) => c.periods.length)),
              summary.currency,
            )}
            data={cohorts.cohorts}
            empty="No cohort began in the window."
          />
          <div className="flex flex-col gap-0.5">
            <Defined definitions={definitions} definition="cohort.size" />
            <Defined definitions={definitions} definition="cohort.subscribed">
              {` Each column is a period from that start. A dotted cell has fewer than ${summary.minReadable} members: too few to read, so marked, never hidden. Hover for its fraction and its revenue per member.`}
            </Defined>
            <Defined definitions={definitions} definition="cohort.revenue_per_member" />
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          The cohorts need{" "}
          {cohorts.waitsFor.length > 0
            ? cohorts.waitsFor.map((w) => `${w.title}'s webhook`).join(" or ")
            : "a source of subscriber events"}
          , which sends each trial, payment and lapse as it happens.{" "}
          <ConnectionsLink slug={slug}>Set it up in Connections</ConnectionsLink>.
        </p>
      )}
    </Section>
  );
}

type CampaignRow = Summary["campaigns"][number];

/** The columns; a campaign's tag opens its link on the Links page. */
const campaignColumns = (slug: string): Columns<CampaignRow> => [
  {
    id: "campaign",
    header: "Campaign",
    meta: { pinned: true },
    cell: ({ row }) => (
      <Link
        id={tokenAnchor.numbers(row.original.campaign)}
        to="/projects/$slug/links"
        params={{ slug }}
        hash={tokenAnchor.links(row.original.campaign)}
        className="scroll-mt-4 underline underline-offset-2 hover:text-foreground"
      >
        {row.original.campaign}
      </Link>
    ),
  },
  {
    id: "views",
    header: "Page views",
    cell: ({ row }) => (row.original.pageViews === null ? "–" : number(row.original.pageViews)),
  },
  {
    id: "downloads",
    header: "First-time downloads",
    cell: ({ row }) => (row.original.downloads === null ? "–" : number(row.original.downloads)),
  },
  {
    id: "rate",
    header: "Downloads per page view",
    cell: ({ row }) =>
      row.original.downloadsPerView ? <RatioText ratio={row.original.downloadsPerView} /> : "–",
  },
];

/** The campaigns: page views and first-time downloads by campaign tag, and the rate between. */
export function CampaignsSection({ slug, summary }: { slug: string; summary: Summary }) {
  const empty = neverImported([summary.campaignsSource], summary.freshness);
  if (empty.length > 0) {
    return (
      <Section title="Campaigns">
        <EmptyLine
          slug={slug}
          what="the campaigns, by the campaign tags of the project's links"
          titles={empty}
        />
      </Section>
    );
  }
  return (
    <Section title="Campaigns">
      <DataTable
        columns={campaignColumns(slug)}
        data={summary.campaigns}
        empty="No campaign tag had a page view or a download in the window."
      />
      <p className="text-xs text-muted-foreground">
        Apple's Detailed reports hide small rows for privacy, so these never add up to the totals
        above. {summary.definitions["campaign.downloads_per_view"].sentence}
      </p>
    </Section>
  );
}
