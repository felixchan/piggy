import { filled, type PayoutDeclaration } from "@piggy/creators";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { Skeleton } from "@piggy/ui/components/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Page, Section } from "../../../components/page.tsx";
import type { PayoutsPageInfo } from "../../../lib/api.ts";
import { cents, payoutBadge } from "../../../lib/creators.ts";
import { proposalBadges } from "../../../lib/door.ts";
import { counted, day } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";
import { CheckCard } from "../../../payouts/check.tsx";

export const Route = createFileRoute("/_app/projects/$slug_/payouts")({ component: Payouts });

type Batch = PayoutsPageInfo["batches"][number];

/** What a page's money is read against: the program's currency and its provider. */
interface Money {
  currency: string;
  provider: PayoutDeclaration;
}

/** One batch: its month and status, and each payout with its creator, amount, method and status. */
function BatchCard({
  slug,
  batch,
  money: { currency, provider },
}: {
  slug: string;
  batch: Batch;
  money: Money;
}) {
  const badge = proposalBadges[batch.status];
  return (
    <li aria-label={batch.summary} className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium tabular-nums">{batch.period ?? "–"}</span>
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <span>{batch.summary}</span>
        <span className="ml-auto text-muted-foreground">proposed {day(batch.createdAt)}</span>
      </div>
      {batch.status === "waiting" && (
        <p className="text-muted-foreground">
          It waits on you:{" "}
          <Link to="/waiting" className="underline underline-offset-2">
            Waiting on you
          </Link>
          .
        </p>
      )}
      {batch.payouts.length > 0 && (
        <div className="rounded-lg border">
          <Table aria-label={`Payouts for ${batch.period ?? "the month"}`}>
            <TableHeader>
              <TableRow>
                <TableHead>Creator</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Method</TableHead>
                <TableHead>Statement</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batch.payouts.map((payout) => (
                <TableRow key={payout.id}>
                  <TableCell>
                    <Link
                      to="/projects/$slug/creators/$id"
                      params={{ slug, id: payout.creatorId }}
                      className="underline-offset-4 hover:underline"
                    >
                      {payout.creatorName}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {cents(payout.amountCents, currency)}
                  </TableCell>
                  <TableCell>{provider.methods[payout.paymentMethod]?.title}</TableCell>
                  <TableCell className="min-w-48 whitespace-normal text-muted-foreground tabular-nums">
                    {payout.statement
                      ? `${counted(payout.statement.lines, "line", "lines")}: payments ${cents(payout.statement.paymentsCents, currency)}, refunds ${cents(payout.statement.refundsCents, currency)}`
                      : "–"}
                  </TableCell>
                  <TableCell className="min-w-48 whitespace-normal">
                    <span className="flex flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge variant={payoutBadge(payout.status, provider).variant}>
                          {payoutBadge(payout.status, provider).label}
                        </Badge>
                        {payout.sentAt && (
                          <span className="text-muted-foreground">{day(payout.sentAt)}</span>
                        )}
                      </span>
                      {payout.status === "failed" && (
                        <span className="text-destructive">
                          {payout.error}. Its lines pay in the next batch.
                        </span>
                      )}
                    </span>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </li>
  );
}

/**
 * The provider's year-end reminder, in its filing month: the creators at
 * or over the threshold whose year-end forms it files, in its own words.
 */
function YearEndCard({
  card,
  currency,
}: {
  card: NonNullable<PayoutsPageInfo["yearEnd"]>;
  currency: string;
}) {
  const { form } = card;
  const words = { threshold: cents(card.thresholdCents, currency), year: String(card.year) };
  return (
    <Card size="sm" className="max-w-3xl" aria-label={form.many}>
      <CardContent className="flex flex-col gap-2 text-sm">
        <p className="font-medium">
          {form.many} for {card.year}
        </p>
        {card.creators.length === 0 ? (
          <p className="text-muted-foreground">{filled(form.noneLine, words)}</p>
        ) : (
          <>
            <p className="text-muted-foreground">{filled(form.filesLine, words)}</p>
            <ul className="flex flex-col gap-1">
              {card.creators.map((creator) => (
                <li key={creator.creatorId} className="flex gap-2">
                  <span>{creator.name}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {cents(creator.totalCents, currency)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * A project's payouts: each month's batch with its payouts and their
 * status (the failed ones with why), the check's last numbers, each
 * creator's year so far, and the provider's year-end card in its month.
 */
function Payouts() {
  const { slug } = Route.useParams();
  const { data: project } = useQuery(queries.project(slug));
  const { data } = useQuery(queries.payouts(slug));
  return (
    <Page
      title={`${project?.name ?? slug} · Payouts`}
      description={
        data
          ? `Each month's batch, proposed on payday and approved by you, then sent by ${data.provider.title}: ${data.provider.summary}`
          : "Each month's batch, proposed on payday and approved by you."
      }
      actions={
        <Button variant="outline" render={<Link to="/projects/$slug/creators" params={{ slug }} />}>
          Creators
        </Button>
      }
    >
      {data === undefined ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          {data.yearEnd && (
            <Section title={data.yearEnd.form.many}>
              <YearEndCard card={data.yearEnd} currency={data.currency} />
            </Section>
          )}
          <Section title="Batches">
            {data.batches.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No batch yet. One is proposed on the program's payday, when anyone has something to
                be paid.
              </p>
            ) : (
              <ul aria-label="Batches" className="divide-y rounded-lg border">
                {data.batches.map((batch) => (
                  <BatchCard key={batch.proposalId} slug={slug} batch={batch} money={data} />
                ))}
              </ul>
            )}
          </Section>
          <Section title="The check">
            {data.check ? (
              <div className="max-w-3xl">
                <CheckCard check={data.check} money={data} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No check yet: it comes with a batch.</p>
            )}
          </Section>
          <Section title={`${data.year.year} so far`}>
            {data.year.creators.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing sent this year yet.</p>
            ) : (
              <div className="max-w-3xl rounded-lg border">
                <Table aria-label="The year's totals">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Creator</TableHead>
                      <TableHead className="text-right">Sent this year</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.year.creators.map((creator) => (
                      <TableRow key={creator.creatorId}>
                        <TableCell>{creator.name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {cents(creator.totalCents, data.currency)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}
