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
import { createFileRoute } from "@tanstack/react-router";
import { BanIcon, KeyRoundIcon, PencilIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Page, Section } from "../../../components/page.tsx";
import { EditAgentForm } from "../../../door/agent-form.tsx";
import { CapsToday, keyShown, lastSeen, ScopeBadges } from "../../../door/agent-parts.tsx";
import { KeyOnce } from "../../../door/key-once.tsx";
import { type ActionInfo, api, type Keyed, read, reasonOf } from "../../../lib/api.ts";
import { actionLine, outcomeBadges } from "../../../lib/door.ts";
import { day, when } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/agents/$name")({ component: AgentPage });

/** One fact about the agent: a label and its value. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** The agent's log, newest first: each write, each refusal, and its reads counted by day. */
function ActionLog({ actions }: { actions: ActionInfo[] }) {
  if (actions.length === 0) return <p className="text-sm text-muted-foreground">Nothing yet.</p>;
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>When</TableHead>
            <TableHead>Door tool</TableHead>
            <TableHead>Outcome</TableHead>
            <TableHead>What</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {actions.map((action) => {
            const badge = outcomeBadges[action.outcome];
            return (
              <TableRow key={action.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {when(action.at)}
                </TableCell>
                <TableCell className="font-mono">{action.tool}</TableCell>
                <TableCell>
                  <Badge variant={badge.variant}>{badge.label}</Badge>
                </TableCell>
                <TableCell className="min-w-64 whitespace-normal">{actionLine(action)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

/**
 * One agent: its key by its prefix, its scopes, projects and caps today,
 * Replace key and Revoke, and its action log.
 */
function AgentPage() {
  const { name } = Route.useParams();
  const queryClient = useQueryClient();
  const { data } = useQuery(queries.agent(name));
  const [keyed, setKeyed] = useState<Keyed | null>(null);
  const [editing, setEditing] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["agents"] });
  const replace = useMutation({
    mutationFn: () => read(api.agents[":name"].key.$post({ param: { name } })),
    onSuccess: async (made) => {
      setKeyed(made);
      await refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: () => read(api.agents[":name"].revoke.$post({ param: { name } })),
    onSuccess: refresh,
  });

  if (!data) return <Page title="Agent">{<Skeleton className="h-40" />}</Page>;
  const { agent, actions } = data;
  const live = agent.revokedAt === null;
  return (
    <Page
      title={agent.title}
      description={
        live
          ? `${agent.name}, last seen ${lastSeen(agent).toLowerCase()}.`
          : `${agent.name}, revoked.`
      }
      actions={
        live && (
          <>
            <Button variant="outline" disabled={editing} onClick={() => setEditing(true)}>
              <PencilIcon />
              Edit
            </Button>
            <Button
              variant="outline"
              disabled={replace.isPending || keyed !== null}
              onClick={() => {
                if (window.confirm(`Replace ${agent.title}'s key? The old one stops working now.`))
                  replace.mutate();
              }}
            >
              <KeyRoundIcon />
              Replace key
            </Button>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() => {
                if (window.confirm(`Revoke ${agent.title}? Its key stops working now.`))
                  revoke.mutate();
              }}
            >
              <BanIcon />
              Revoke
            </Button>
          </>
        )
      }
    >
      {keyed && <KeyOnce keyed={keyed} onDone={() => setKeyed(null)} />}
      {(replace.error || revoke.error) && (
        <p className="text-sm text-destructive">{reasonOf(replace.error ?? revoke.error)}</p>
      )}
      {editing && (
        <Section title="Edit the agent">
          <Card className="max-w-3xl">
            <CardContent>
              <EditAgentForm agent={agent} onDone={() => setEditing(false)} />
            </CardContent>
          </Card>
        </Section>
      )}
      <Card className="max-w-3xl">
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <Fact label="Key">
              {live ? (
                <span className="font-mono">{keyShown(agent)}</span>
              ) : (
                <Badge variant="outline">Revoked {day(agent.revokedAt ?? agent.createdAt)}</Badge>
              )}
            </Fact>
            <Fact label="Projects">
              {agent.projects.length === 0 ? "Every project" : agent.projects.join(", ")}
            </Fact>
            <Fact label="Scopes">
              <ScopeBadges agent={agent} />
            </Fact>
            <Fact label="Today">
              <CapsToday agent={agent} />
            </Fact>
            <Fact label="Made">{day(agent.createdAt)}</Fact>
          </dl>
        </CardContent>
      </Card>
      <Section title="Action log">
        <ActionLog actions={actions} />
      </Section>
    </Page>
  );
}
