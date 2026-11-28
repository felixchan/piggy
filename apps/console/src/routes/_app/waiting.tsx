import { Skeleton } from "@piggy/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Page, Section } from "../../components/page.tsx";
import { DecidedProposal, WaitingProposal } from "../../door/proposals.tsx";
import { queries } from "../../lib/queries.ts";

export const Route = createFileRoute("/_app/waiting")({ component: Waiting });

/**
 * Waiting on you: what the agents proposed, newest first, each approved or
 * declined here and nowhere else; below, what was decided, with what
 * applying made or why it failed.
 */
function Waiting() {
  const { data: proposals } = useQuery(queries.proposals());
  if (!proposals) return <Page title="Waiting on you">{<Skeleton className="h-40" />}</Page>;
  const waiting = proposals.filter((p) => p.status === "waiting");
  const decided = proposals.filter((p) => p.status !== "waiting");
  return (
    <Page
      title="Waiting on you"
      description="What the agents propose. Nothing with a consequence happens until you approve it, and approving does it."
    >
      <Section title="Waiting">
        {waiting.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing waits on you.</p>
        ) : (
          <ul aria-label="Waiting" className="divide-y rounded-lg border">
            {waiting.map((proposal) => (
              <WaitingProposal key={proposal.id} proposal={proposal} />
            ))}
          </ul>
        )}
      </Section>
      {decided.length > 0 && (
        <Section title="Decided">
          <ul aria-label="Decided" className="divide-y rounded-lg border">
            {decided.map((proposal) => (
              <DecidedProposal key={proposal.id} proposal={proposal} />
            ))}
          </ul>
        </Section>
      )}
    </Page>
  );
}
