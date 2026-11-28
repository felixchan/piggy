import {
  creatorPlatforms,
  creatorStages,
  dealLine,
  openInviteStatuses,
  type PayoutDeclaration,
} from "@piggy/creators";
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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { CopyButton } from "../../../components/copy-button.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { api, type CreatorPageInfo, read, reasonOf } from "../../../lib/api.ts";
import {
  cents,
  channelLine,
  codeBadges,
  dealBadges,
  holdLine,
  inviteBadges,
  payoutBadge,
  percent,
  sentence,
  share,
} from "../../../lib/creators.ts";
import { ago, day, number, shortDay, when } from "../../../lib/format.ts";
import { messageLabel, threadBadges } from "../../../lib/outreach.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug_/creators_/$id")({
  component: CreatorPage,
});

/** One figure: its name above it. */
function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/** What the creator has brought, and where every cent of it stands. */
function Money({ money, currency }: { money: CreatorPageInfo["money"]; currency: string }) {
  const { counts, standing } = money;
  const amount = (value: number) => cents(value, currency);
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardContent>
          <dl aria-label="Money" className="grid grid-cols-3 gap-4 sm:grid-cols-5 lg:grid-cols-9">
            <Figure label="Redemptions" value={number(counts.redemptions)} />
            <Figure label="Trials" value={number(counts.trials)} />
            <Figure label="Paying subscribers" value={number(counts.paying)} />
            <Figure label="Proceeds" value={amount(standing.proceedsCents)} />
            <Figure label="Earned" value={amount(standing.earnedCents)} />
            <Figure
              label={`In the ${money.holdDays}-day hold`}
              value={amount(standing.pendingCents)}
            />
            <Figure label="Payable" value={amount(standing.payableCents)} />
            <Figure label="Held" value={amount(standing.heldCents)} />
            <Figure label="Paid" value={amount(standing.paidCents)} />
          </dl>
        </CardContent>
      </Card>
      {money.lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">No earnings lines yet.</p>
      ) : (
        <div className="rounded-lg border">
          <Table aria-label="Earnings lines">
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Proceeds</TableHead>
                <TableHead className="text-right">Share</TableHead>
                <TableHead className="text-right">Earned</TableHead>
                <TableHead>Payable</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {money.lines.map((line) => (
                <TableRow key={line.id}>
                  <TableCell className="whitespace-nowrap">{day(line.occurredAt)}</TableCell>
                  <TableCell className="font-mono text-xs">{line.eventId}</TableCell>
                  <TableCell>{line.type.replace("_", " ")}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {amount(line.proceedsCents)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{share(line.shareBps)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {amount(line.amountCents)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {line.paid ? "Paid" : day(line.payableAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

/**
 * The creator's code: their word inside the program's Apple offer, its
 * state (waiting and why, making, active, ending, ended), Apple's words
 * when it failed, and Retry then. It ends only with the deal.
 */
function Code({ slug, code }: { slug: string; code: NonNullable<CreatorPageInfo["code"]> }) {
  const queryClient = useQueryClient();
  const badge = codeBadges[code.status];
  const retry = useMutation({
    mutationFn: () =>
      read(
        api.projects[":slug"].creators.codes[":id"].retry.$post({ param: { slug, id: code.id } }),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["projects", slug, "creators"] }),
  });
  return (
    <Card aria-label="Code">
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {code.word && <span className="font-mono">{code.word}</span>}
          {code.status === "failed" && (
            <span className="ml-auto">
              <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>
                Retry
              </Button>
            </span>
          )}
        </div>
        {code.waits && <p className="text-muted-foreground">{sentence(code.waits)}</p>}
        {code.error && <p className="text-destructive">{code.error}</p>}
        {retry.error && <p className="text-destructive">{reasonOf(retry.error)}</p>}
      </CardContent>
    </Card>
  );
}

type Payouts = CreatorPageInfo["payouts"];

/** When the tax form on file runs out: its day, never for one that doesn't run out, or nothing while none is on file. */
const runsOut = (payee: Payouts["payee"]): string => {
  if (!payee?.taxFormOnFileAt) return "–";
  return payee.taxFormExpiresAt ? day(payee.taxFormExpiresAt) : "Doesn't";
};

/**
 * How the program's provider pays the creator: their invite (its status
 * and the onboarding link to copy), the tax form on file and when it runs
 * out, and the invite to the provider, which emails the creator the link
 * itself.
 */
function Payee({
  slug,
  id,
  payouts,
  currency,
  provider,
}: {
  slug: string;
  id: string;
  payouts: Payouts;
  currency: string;
  provider: PayoutDeclaration;
}) {
  const queryClient = useQueryClient();
  const invite = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].creators[":id"].invite.$post({ param: { slug, id } })),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["projects", slug, "creators", id] }),
  });
  const { payee } = payouts;
  const form = provider.taxForms[payouts.taxForm]?.title;
  const open =
    payee !== null && (openInviteStatuses as readonly string[]).includes(payee.inviteStatus);
  return (
    <Card aria-label="Payee">
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {payee ? (
            <Badge variant={inviteBadges[payee.inviteStatus].variant}>
              {inviteBadges[payee.inviteStatus].label}
            </Badge>
          ) : (
            <Badge variant="outline">Not invited</Badge>
          )}
          <span>
            {provider.methods[payouts.paymentMethod]?.title}, with a {form}
          </span>
          <span className="ml-auto">
            <Button
              size="sm"
              variant={payee ? "outline" : "default"}
              disabled={invite.isPending || open}
              onClick={() => invite.mutate()}
            >
              {payee ? "Invite again" : `Invite to ${provider.title}`}
            </Button>
          </span>
        </div>
        {payee?.onboardingUrl && open && (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={payee.onboardingUrl}
              className="break-all underline underline-offset-2"
              rel="noreferrer"
              target="_blank"
            >
              {payee.onboardingUrl}
            </a>
            <CopyButton text={payee.onboardingUrl} name="Copy the onboarding link" />
          </div>
        )}
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Figure
            label={`${form} on file`}
            value={payee?.taxFormOnFileAt ? day(payee.taxFormOnFileAt) : "Not yet"}
          />
          <Figure label="Runs out" value={runsOut(payee)} />
          <Figure
            label={`Sent in ${payouts.year.year}`}
            value={cents(payouts.year.totalCents, currency)}
          />
        </dl>
        {payee === null && (
          <p className="text-muted-foreground">
            Signing their agreement asks {provider.title} for their own page, where they enter their
            bank details and their {form}, and shows it on their page; Invite to {provider.title}{" "}
            has {provider.title} email it instead. Piggy keeps neither. Until it is done, their
            payouts are held.
          </p>
        )}
        {payee?.error && <p className="text-destructive">{payee.error}</p>}
        {invite.error && <p className="text-destructive">{reasonOf(invite.error)}</p>}
      </CardContent>
    </Card>
  );
}

type Invitation = NonNullable<CreatorPageInfo["invitation"]>;

/**
 * The creator's invitation to the creators' host: its link
 * to copy, whether and when they signed and under which agreement, and
 * Send the invitation by email. The agents send it in the thread
 * otherwise (the `invite` rule's task).
 */
function InvitationCard({
  slug,
  id,
  invitation,
}: {
  slug: string;
  id: string;
  invitation: Invitation;
}) {
  const queryClient = useQueryClient();
  const send = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].creators[":id"].invitation.$post({ param: { slug, id } })),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["projects", slug, "creators", id] }),
  });
  const { url, signed, emailed } = invitation;
  return (
    <Card aria-label="Invitation">
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {signed ? (
            <Badge variant="secondary">Signed</Badge>
          ) : (
            <Badge variant="outline">Not signed</Badge>
          )}
          <span>
            {signed
              ? `Signed agreement ${signed.version}, ${when(signed.at)}`
              : "The deal waits for their signature: no code is made at Apple before it."}
          </span>
          {!signed && url !== null && (
            <span className="ml-auto">
              <Button
                size="sm"
                variant="outline"
                disabled={send.isPending || emailed !== null}
                onClick={() => send.mutate()}
              >
                Send the invitation by email
              </Button>
            </span>
          )}
        </div>
        {url === null ? (
          <p className="text-muted-foreground">
            Set the creators' host on the Program page: the invitation's link is made from it.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-all font-mono text-xs">{url}</span>
            <CopyButton text={url} name="Copy the invitation's link" />
          </div>
        )}
        {emailed && (
          <p className="text-muted-foreground">
            Emailed {when(emailed.at)}: {emailed.status}
          </p>
        )}
        {send.error && <p className="text-destructive">{reasonOf(send.error)}</p>}
      </CardContent>
    </Card>
  );
}

/** Every payout of the creator's, with its statement: the lines' sums and the amount. */
function PayoutList({
  payouts,
  currency,
  provider,
}: {
  payouts: Payouts["payouts"];
  currency: string;
  provider: PayoutDeclaration;
}) {
  if (payouts.length === 0) return <p className="text-sm text-muted-foreground">No payouts yet.</p>;
  return (
    <div className="rounded-lg border">
      <Table aria-label="Payouts and statements">
        <TableHeader>
          <TableRow>
            <TableHead>Month</TableHead>
            <TableHead className="text-right">Payments</TableHead>
            <TableHead className="text-right">Refunds</TableHead>
            <TableHead className="text-right">Paid</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {payouts.map((payout) => (
            <TableRow key={payout.id}>
              <TableCell className="tabular-nums">{payout.period}</TableCell>
              <TableCell className="text-right tabular-nums">
                {payout.statement ? cents(payout.statement.paymentsCents, currency) : "–"}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {payout.statement ? cents(payout.statement.refundsCents, currency) : "–"}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {cents(payout.amountCents, currency)}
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
  );
}

/** End deal: the creator ends, and their code is switched off at Apple; their subscribers keep earning. */
function EndDeal({ slug, id, name }: { slug: string; id: string; name: string }) {
  const queryClient = useQueryClient();
  const end = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].creators[":id"].end.$post({ param: { slug, id } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["projects", slug, "creators"] }),
  });
  return (
    <span className="ml-auto flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="ghost"
        disabled={end.isPending}
        onClick={() => {
          if (
            window.confirm(
              `End ${name}'s deal? Their code is switched off at Apple for good, so it takes no new redemptions; their subscribers keep earning for their window.`,
            )
          )
            end.mutate();
        }}
      >
        End deal
      </Button>
      {end.error && <span className="text-destructive">{reasonOf(end.error)}</span>}
    </span>
  );
}

/**
 * One creator: who they are and where they post, the deal and its code,
 * the money they've brought, their threads, their posts with each check,
 * open holds, and notes.
 */
function CreatorPage() {
  const { slug, id } = Route.useParams();
  const { data: page } = useQuery(queries.creator(slug, id));
  if (!page) return <Page title="Creator">{<Skeleton className="h-40" />}</Page>;
  const { creator } = page;
  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          {creator.name}
          <Badge variant="secondary">{creatorStages[creator.stage].title}</Badge>
          {creator.word && <span className="font-mono text-base">{creator.word}</span>}
        </span>
      }
      description={
        <span>
          {creator.country.toUpperCase()}
          {creator.email && ` · ${creator.email}`}
          {creator.emailSourceUrl && (
            <>
              {" · "}
              <a
                href={creator.emailSourceUrl}
                className="underline underline-offset-2"
                rel="noreferrer"
                target="_blank"
              >
                where the email was published
              </a>
            </>
          )}
          {` · found by ${creator.foundByName}, ${day(creator.createdAt)}`}
        </span>
      }
      actions={
        <Button variant="outline" render={<Link to="/projects/$slug/creators" params={{ slug }} />}>
          All creators
        </Button>
      }
    >
      {page.holds.length > 0 && (
        <Section title="Open holds">
          <ul aria-label="Open holds" className="divide-y rounded-lg border border-destructive">
            {page.holds.map((hold) => (
              <li key={hold.id} className="p-3 text-sm">
                <span className="font-medium">{holdLine(hold.reason, page.provider)}</span>
                <span className="text-muted-foreground"> · since {when(hold.openedAt)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {page.invitation && (
        <Section title="Invitation">
          <InvitationCard slug={slug} id={id} invitation={page.invitation} />
        </Section>
      )}
      <Section title="Money">
        <Money money={page.money} currency={page.currency} />
      </Section>
      <Section title="Payee">
        <Payee
          slug={slug}
          id={id}
          payouts={page.payouts}
          currency={page.currency}
          provider={page.provider}
        />
      </Section>
      <Section title="Payouts">
        <PayoutList
          payouts={page.payouts.payouts}
          currency={page.currency}
          provider={page.provider}
        />
      </Section>
      <Section title="Deal">
        {page.deal ? (
          <Card>
            <CardContent className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Badge variant={dealBadges[page.deal.status].variant}>
                {dealBadges[page.deal.status].label}
              </Badge>
              <span className="font-medium">{dealLine(page.deal, page.currency)}</span>
              <span className="text-muted-foreground">approved {day(page.deal.approvedAt)}</span>
              {page.deal.status !== "ended" && <EndDeal slug={slug} id={id} name={creator.name} />}
            </CardContent>
          </Card>
        ) : (
          <p className="text-sm text-muted-foreground">No deal yet.</p>
        )}
      </Section>
      {page.code && (
        <Section title="Code">
          <Code slug={slug} code={page.code} />
        </Section>
      )}
      <Section title="Channels">
        <ul aria-label="Channels" className="divide-y rounded-lg border">
          {page.channels.map((channel) => (
            <li key={channel.id} className="flex flex-col gap-2 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a href={channel.url} className="font-medium underline-offset-4 hover:underline">
                  {channelLine(channel)}
                </a>
                <span className="text-muted-foreground">
                  engagement {percent(channel.engagement)}
                  {channel.audienceCountries.length > 0 &&
                    ` · audience ${channel.audienceCountries.join(", ").toUpperCase()}`}
                </span>
              </div>
              {channel.measurements.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {channel.measurements
                    .map((m) => `${shortDay(m.measuredAt.slice(0, 10))}: ${number(m.followers)}`)
                    .join(" · ")}
                </p>
              )}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Threads">
        {page.threads.length === 0 ? (
          <p className="text-sm text-muted-foreground">No one has written to them yet.</p>
        ) : (
          <ul aria-label="Threads" className="divide-y rounded-lg border">
            {page.threads.map((thread) => (
              <li
                key={thread.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm"
              >
                <Badge variant={threadBadges[thread.status].variant}>
                  {threadBadges[thread.status].label}
                </Badge>
                <Link
                  to="/projects/$slug/outreach/$threadId"
                  params={{ slug, threadId: thread.id }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {thread.subject}
                </Link>
                {thread.last && (
                  <span className="text-muted-foreground">
                    {messageLabel(thread.last.direction, thread.last.kind)}, {ago(thread.last.at)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Posts">
        {page.posts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No posts yet.</p>
        ) : (
          <ul aria-label="Posts" className="divide-y rounded-lg border">
            {page.posts.map((post) => (
              <li key={post.id} aria-label={post.url} className="flex flex-col gap-2 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-muted-foreground tabular-nums">
                    {shortDay(post.postedOn)}
                  </span>
                  <Badge variant="secondary">{creatorPlatforms[post.platform].title}</Badge>
                  <a href={post.url} className="break-all underline-offset-4 hover:underline">
                    {post.url}
                  </a>
                </div>
                {post.checks.length === 0 ? (
                  <p className="text-muted-foreground">Not checked yet.</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {post.checks.map((check) => (
                      <li key={check.id} className="flex flex-wrap items-center gap-2">
                        <Badge variant={check.disclosed ? "outline" : "destructive"}>
                          {check.disclosed ? "Disclosed" : "No disclosure"}
                        </Badge>
                        <Badge variant={check.claimsOk ? "outline" : "destructive"}>
                          {check.claimsOk ? "Claims fine" : "Claims off"}
                        </Badge>
                        <span className="text-muted-foreground">
                          {check.by}, {when(check.checkedAt)}
                          {check.note && ` · ${check.note}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Notes">
        {page.notes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No notes yet.</p>
        ) : (
          <ul aria-label="Notes" className="divide-y rounded-lg border">
            {page.notes.map((note) => (
              <li key={note.id} className="flex flex-col gap-1 p-3 text-sm">
                <span className="text-muted-foreground">
                  {note.by}, {when(note.createdAt)}
                </span>
                <p className="whitespace-pre-line">{note.body}</p>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}
