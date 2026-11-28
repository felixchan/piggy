import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Spinner } from "@piggy/ui/components/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ConnectionStatus } from "../../../components/connection-status.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { api, type OutreachPage, read, reasonOf } from "../../../lib/api.ts";
import { ago, day, number, when } from "../../../lib/format.ts";
import {
  goesLine,
  messageLabel,
  rampLine,
  shortHash,
  suppressionLine,
  threadBadges,
} from "../../../lib/outreach.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug_/outreach")({ component: Outreach });

/** One figure: its name above it. */
function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/** Today's sends against the day's cap, where the ramp stands, and the mailbox's health, with Unpause. */
function Today({ slug, page }: { slug: string; page: OutreachPage }) {
  const queryClient = useQueryClient();
  const unpause = useMutation({
    mutationFn: () => read(api.projects[":slug"].outreach.unpause.$post({ param: { slug } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queries.outreach(slug).queryKey }),
  });
  const { today, mailbox } = page;
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 text-sm">
        <dl aria-label="Today" className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Figure label="Today" value={`${number(today.sends)} of ${number(today.cap)}`} />
          <Figure label="Day of the ramp" value={number(today.rampDay)} />
          <Figure
            label="Day cap"
            value={`${number(today.cap)}, at most ${number(today.dailyCap)}`}
          />
          <Figure
            label="First send"
            value={today.firstSentAt ? day(today.firstSentAt) : "Not yet"}
          />
        </dl>
        <p className="text-muted-foreground">The ramp: {rampLine(today.ramp)}.</p>
        <section aria-label="Mailbox" className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {mailbox ? (
            <>
              <ConnectionStatus state={mailbox.status} />
              <span className="font-medium">{mailbox.address ?? "No address saved"}</span>
              {mailbox.readAt && (
                <span className="text-muted-foreground">read {ago(mailbox.readAt)}</span>
              )}
              {mailbox.lastError && <span className="text-destructive">{mailbox.lastError}</span>}
            </>
          ) : (
            <>
              <ConnectionStatus state="not-connected" />
              <span className="text-muted-foreground">
                Connect Gmail on the project's page: nothing goes without a mailbox.
              </span>
            </>
          )}
        </section>
        {mailbox?.paused && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive p-3"
          >
            <Badge variant="destructive">Paused</Badge>
            <span>
              {mailbox.pausedReason}
              {mailbox.pausedAt && ` Since ${when(mailbox.pausedAt)}.`} Nothing goes until you
              unpause it.
            </span>
            <Button
              size="sm"
              className="ml-auto"
              disabled={unpause.isPending}
              onClick={() => unpause.mutate()}
            >
              {unpause.isPending && <Spinner />}
              Unpause
            </Button>
            {unpause.error && <p className="text-destructive">{reasonOf(unpause.error)}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** What will go, soonest first, each in its recipient's time. */
function Queue({ slug, queue }: { slug: string; queue: OutreachPage["queue"] }) {
  if (queue.length === 0) return <p className="text-sm text-muted-foreground">Nothing waits.</p>;
  return (
    <div className="rounded-lg border">
      <Table aria-label="Queue">
        <TableHeader>
          <TableRow>
            <TableHead>Creator</TableHead>
            <TableHead>Goes</TableHead>
            <TableHead>What</TableHead>
            <TableHead>Subject</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {queue.map((row) => (
            <TableRow key={row.id}>
              <TableCell className="font-medium">
                <Link
                  to="/projects/$slug/creators/$id"
                  params={{ slug, id: row.creator.id }}
                  className="underline-offset-4 hover:underline"
                >
                  {row.creator.name}
                </Link>
              </TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {row.scheduledFor ? goesLine(row.scheduledFor, row.zone) : "–"}
              </TableCell>
              <TableCell>
                <Badge variant="outline">{messageLabel("out", row.kind)}</Badge>
              </TableCell>
              <TableCell className="min-w-48 whitespace-normal">
                <Link
                  to="/projects/$slug/outreach/$threadId"
                  params={{ slug, threadId: row.threadId }}
                  className="underline-offset-4 hover:underline"
                >
                  {row.subject}
                </Link>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Every thread, newest first: its creator, its last message and its status. */
function Threads({ slug, threads }: { slug: string; threads: OutreachPage["threads"] }) {
  if (threads.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No threads yet: an agent with the Outreach scope writes the first pitch.
      </p>
    );
  }
  return (
    <div className="rounded-lg border">
      <Table aria-label="Threads">
        <TableHeader>
          <TableRow>
            <TableHead>Creator</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Subject</TableHead>
            <TableHead>Last</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {threads.map((thread) => {
            const badge = threadBadges[thread.status];
            return (
              <TableRow key={thread.id}>
                <TableCell className="font-medium">
                  <Link
                    to="/projects/$slug/creators/$id"
                    params={{ slug, id: thread.creator.id }}
                    className="underline-offset-4 hover:underline"
                  >
                    {thread.creator.name}
                  </Link>
                </TableCell>
                <TableCell>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </TableCell>
                <TableCell className="min-w-48 whitespace-normal">
                  <Link
                    to="/projects/$slug/outreach/$threadId"
                    params={{ slug, threadId: thread.id }}
                    className="underline-offset-4 hover:underline"
                  >
                    {thread.subject}
                  </Link>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {thread.last
                    ? `${messageLabel(thread.last.direction, thread.last.kind)}, ${ago(thread.last.at)}`
                    : "–"}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/** The suppression list: counts by reason, then each address's hash, never the address. */
function Suppressed({ suppressions }: { suppressions: OutreachPage["suppressions"] }) {
  if (suppressions.counts.length === 0) {
    return <p className="text-sm text-muted-foreground">No address is suppressed.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Suppressed by reason" className="flex flex-wrap gap-2">
        {suppressions.counts.map((row) => (
          <li key={row.reason} className="flex items-baseline gap-2 rounded-lg border px-3 py-2">
            <span className="text-sm">{suppressionLine(row.reason)}</span>
            <span className="text-lg font-semibold tabular-nums">{number(row.count)}</span>
          </li>
        ))}
      </ul>
      <div className="rounded-lg border">
        <Table aria-label="Suppressed addresses">
          <TableHeader>
            <TableRow>
              <TableHead>Address (sha256)</TableHead>
              <TableHead>Why</TableHead>
              <TableHead>When</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {suppressions.hashes.map((row) => (
              <TableRow key={row.addressHash}>
                <TableCell className="font-mono text-xs">{shortHash(row.addressHash)}…</TableCell>
                <TableCell>{suppressionLine(row.reason)}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {day(row.at)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/**
 * A project's outreach: today against the day's cap and the ramp, the
 * mailbox's health, what is queued and when it goes, the threads, and the
 * suppression list. Every message is an agent's, through the send rules:
 * there is no Send here.
 */
function Outreach() {
  const { slug } = Route.useParams();
  const { data: project } = useQuery(queries.project(slug));
  const { data: page } = useQuery(queries.outreach(slug));
  const name = project?.name ?? slug;
  return (
    <Page
      title={`${name} · Outreach`}
      description="Agents write; Piggy sends, within its rules, in each creator's own morning."
      actions={
        <Button variant="outline" render={<Link to="/projects/$slug/creators" params={{ slug }} />}>
          Creators
        </Button>
      }
    >
      {page === undefined ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <Today slug={slug} page={page} />
          <Section title={`Queue · ${page.queue.length}`}>
            <Queue slug={slug} queue={page.queue} />
          </Section>
          <Section title={`Threads · ${page.threads.length}`}>
            <Threads slug={slug} threads={page.threads} />
          </Section>
          <Section title="Suppressed">
            <Suppressed suppressions={page.suppressions} />
          </Section>
        </>
      )}
    </Page>
  );
}
