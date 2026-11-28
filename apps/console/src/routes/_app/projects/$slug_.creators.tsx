import { creatorStages } from "@piggy/creators";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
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
import { SettingsIcon } from "lucide-react";
import { Page, Section } from "../../../components/page.tsx";
import type { CreatorListed } from "../../../lib/api.ts";
import { cents, channelLine, codeBadges, pipelineStages } from "../../../lib/creators.ts";
import { ago, number } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug_/creators")({ component: Creators });

/** The stages and how many are in each: the pipeline at a glance. */
function StageCounts({ creators }: { creators: CreatorListed[] }) {
  return (
    <ul aria-label="Stages" className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">
      {pipelineStages.map((stage) => (
        <li
          key={stage}
          aria-label={creatorStages[stage].title}
          className="flex flex-col rounded-lg border p-2"
        >
          <span className="text-xs text-muted-foreground">{creatorStages[stage].title}</span>
          <span className="text-lg font-semibold tabular-nums">
            {number(creators.filter((creator) => creator.stage === stage).length)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** One stage's creators: each one's name, channels, who found them and when, and what they've brought. */
function StageTable({ slug, creators }: { slug: string; creators: CreatorListed[] }) {
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Creator</TableHead>
            <TableHead>Channels</TableHead>
            <TableHead>Found</TableHead>
            <TableHead>Code</TableHead>
            <TableHead className="text-right">Brought</TableHead>
            <TableHead className="text-right">Earned</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {creators.map((creator) => {
            const code = creator.code && codeBadges[creator.code.status];
            return (
              <TableRow key={creator.id}>
                <TableCell className="font-medium">
                  <Link
                    to="/projects/$slug/creators/$id"
                    params={{ slug, id: creator.id }}
                    className="underline-offset-4 hover:underline"
                  >
                    {creator.name}
                  </Link>
                  {creator.word && (
                    <span className="ml-2 font-mono text-xs text-muted-foreground">
                      {creator.word}
                    </span>
                  )}
                </TableCell>
                <TableCell className="min-w-48 whitespace-normal">
                  {creator.channels.map((channel) => (
                    <div key={channel.id}>{channelLine(channel)}</div>
                  ))}
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {creator.foundByAgent?.title ?? "The owner"}, {ago(creator.createdAt)}
                </TableCell>
                <TableCell>{code && <Badge variant={code.variant}>{code.label}</Badge>}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {number(creator.counts.redemptions)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {cents(creator.counts.earnedCents, creator.counts.currency)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * A project's creators, the pipeline: how many are in each stage, then
 * each stage's creators with their channels, who found them and when,
 * their code, and what they've brought.
 */
function Creators() {
  const { slug } = Route.useParams();
  const { data: project } = useQuery(queries.project(slug));
  const { data: creators } = useQuery(queries.creators(slug));
  const name = project?.name ?? slug;
  return (
    <Page
      title={`${name} · Creators`}
      description="The agents find creators and propose deals from the program's menu; you approve them on Waiting on you."
      actions={
        <>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/payouts" params={{ slug }} />}
          >
            Payouts
          </Button>
          <Button
            variant="outline"
            render={<Link to="/projects/$slug/program" params={{ slug }} />}
          >
            <SettingsIcon />
            Program
          </Button>
        </>
      }
    >
      {creators === undefined ? (
        <Skeleton className="h-40" />
      ) : (
        <>
          <StageCounts creators={creators} />
          {creators.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No creators yet: an agent with the Creators scope adds them.
            </p>
          )}
          {pipelineStages.map((stage) => {
            const these = creators.filter((creator) => creator.stage === stage);
            return (
              these.length > 0 && (
                <Section key={stage} title={`${creatorStages[stage].title} · ${these.length}`}>
                  <StageTable slug={slug} creators={these} />
                </Section>
              )
            );
          })}
        </>
      )}
    </Page>
  );
}
