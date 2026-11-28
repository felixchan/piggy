import { freePeriods } from "@piggy/creators";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Page, Section } from "../../../components/page.tsx";
import { ProgramForm } from "../../../creators/program-form.tsx";
import { api, type ProgramInfo, read, reasonOf } from "../../../lib/api.ts";
import { programOfferBadges, sentence } from "../../../lib/creators.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug_/program")({ component: Program });

/**
 * The program's one Apple offer: its state (waiting and why, making,
 * active, failed with Retry), its reference name, its free period and its
 * plan. Every creator's code is made inside it.
 */
function Offer({ slug, offer }: { slug: string; offer: ProgramInfo["offer"] }) {
  const queryClient = useQueryClient();
  const badge = programOfferBadges[offer.status];
  const retry = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].creators.program.offer.retry.$post({ param: { slug } })),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ["projects", slug, "creators", "program"] }),
  });
  return (
    <Card size="sm" className="max-w-3xl" aria-label="The program's offer">
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Badge variant={badge.variant}>{badge.label}</Badge>
          <span className="font-mono">{offer.referenceName}</span>
          <span>{freePeriods[offer.freePeriod].title} free</span>
          <span className="text-muted-foreground">
            {offer.plan === null ? "No plan picked" : `on plan ${offer.plan}`}
          </span>
          {offer.status === "failed" && (
            <span className="ml-auto">
              <Button size="sm" disabled={retry.isPending} onClick={() => retry.mutate()}>
                Retry
              </Button>
            </span>
          )}
        </div>
        {offer.waits && <p className="text-muted-foreground">{sentence(offer.waits)}</p>}
        {offer.error && <p className="text-destructive">{offer.error}</p>}
        {offer.termsChanged && (
          <p className="text-muted-foreground">
            The program's plan or free period has changed since the offer was made. The offer keeps
            its own terms, and Piggy never switches it off: new terms mean a new offer, made by you.
          </p>
        )}
        {retry.error && <p className="text-destructive">{reasonOf(retry.error)}</p>}
      </CardContent>
    </Card>
  );
}

/**
 * The project's creator program: its offer, and every number the owner may
 * change, each with its line.
 */
function Program() {
  const { slug } = Route.useParams();
  const { data: project } = useQuery(queries.project(slug));
  const { data } = useQuery(queries.program(slug));
  return (
    <Page
      title={`${project?.name ?? slug} · Creator program`}
      description="The menu agents propose deals from, and the program's one Apple offer, inside which each creator gets a code of their own word. Off, nothing touches Apple."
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
          {data.refusal && (
            <p role="alert" className="max-w-3xl text-sm text-destructive">
              {data.refusal}
            </p>
          )}
          <Section title="The offer">
            <Offer slug={slug} offer={data.offer} />
          </Section>
          <Section title="Settings">
            <div className="max-w-3xl">
              <ProgramForm
                key={JSON.stringify(data.program)}
                slug={slug}
                program={data.program}
                money={data}
              />
            </div>
          </Section>
        </>
      )}
    </Page>
  );
}
