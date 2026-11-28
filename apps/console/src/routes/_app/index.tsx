import { Button } from "@piggy/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { FailingConnections } from "../../components/failing-connections.tsx";
import { Page, Section } from "../../components/page.tsx";
import { RunTable } from "../../components/run-table.tsx";
import { WatchTable } from "../../components/watch-table.tsx";
import { WaitingCard } from "../../door/waiting-card.tsx";
import { queries } from "../../lib/queries.ts";

export const Route = createFileRoute("/_app/")({ component: Home });

function Home() {
  const failed = useQuery(queries.runs({ status: "failed", limit: 10 }));
  const recent = useQuery(queries.runs({ limit: 10 }));
  const watches = useQuery(queries.watches(undefined));
  const needsYou = failed.data?.runs ?? [];
  const failing = useQuery(queries.failingConnections()).data ?? [];

  return (
    <Page
      title="Home"
      description="What ran, what watches, and what needs you."
      actions={<Button render={<Link to="/tools" />}>Run a tool</Button>}
    >
      <WaitingCard />
      {failing.length > 0 && (
        <Section title="Needs you: failing connections">
          <FailingConnections connections={failing} />
        </Section>
      )}
      {needsYou.length > 0 && (
        <Section
          title="Needs you: failed runs"
          actions={
            <Button
              variant="link"
              size="sm"
              render={<Link to="/runs" search={{ status: "failed" }} />}
            >
              All failed
            </Button>
          }
        >
          <RunTable runs={needsYou} />
        </Section>
      )}
      <Section
        title="Recent runs"
        actions={
          <Button variant="link" size="sm" render={<Link to="/runs" />}>
            All runs
          </Button>
        }
      >
        <RunTable runs={recent.data?.runs ?? []} />
      </Section>
      <Section
        title="Watches"
        actions={
          <Button variant="link" size="sm" render={<Link to="/watches/new" />}>
            New watch
          </Button>
        }
      >
        <WatchTable watches={watches.data ?? []} />
      </Section>
    </Page>
  );
}
