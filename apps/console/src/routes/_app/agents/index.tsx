import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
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
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Page, Section } from "../../../components/page.tsx";
import { NewAgentForm } from "../../../door/agent-form.tsx";
import { CapsToday, keyShown, lastSeen, ScopeBadges } from "../../../door/agent-parts.tsx";
import { KeyOnce } from "../../../door/key-once.tsx";
import type { DoorInfo, Keyed } from "../../../lib/api.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/agents/")({ component: Agents });

/** What each scope opens, from the door tools registry. */
function ScopesOpen({ door }: { door: DoorInfo }) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {door.scopes.map((scope) => (
        <Card key={scope.key} size="sm">
          <CardContent className="flex flex-col gap-2 text-sm">
            <span className="font-medium">{scope.title}</span>
            <span className="text-muted-foreground">{scope.allows}</span>
            <ul className="flex flex-wrap gap-1">
              {scope.doorTools.map((tool) => (
                <li key={tool.name} title={tool.description}>
                  <Badge variant="outline" className="font-mono">
                    {tool.name}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
      <p className="text-sm text-muted-foreground md:col-span-2">
        Every agent also has{" "}
        {door.everyAgent.map((tool) => (
          <code key={tool.name}>{tool.name}</code>
        ))}
        : its scopes, its projects and each cap's use today.
      </p>
    </div>
  );
}

/**
 * The agents that work Piggy through the door: each one's key by its
 * prefix, its scopes, its caps today and when it was last seen. Making one
 * shows its key once, with the address to give it.
 */
function Agents() {
  const { data: agents = [] } = useQuery(queries.agents());
  const door = useQuery(queries.door()).data;
  const [making, setMaking] = useState(false);
  const [keyed, setKeyed] = useState<Keyed | null>(null);
  return (
    <Page
      title="Agents"
      description="Agents work Piggy through the door, over MCP. What each may do is its scopes, its caps and its projects; Piggy enforces them, never the agent."
      actions={
        <Button onClick={() => setMaking(true)} disabled={making || keyed !== null}>
          <PlusIcon />
          Make an agent
        </Button>
      }
    >
      {keyed && <KeyOnce keyed={keyed} onDone={() => setKeyed(null)} />}
      {making && (
        <Section title="Make an agent">
          <Card className="max-w-3xl">
            <CardContent>
              <NewAgentForm
                onMade={(made) => {
                  setMaking(false);
                  setKeyed(made);
                }}
                onCancel={() => setMaking(false)}
              />
            </CardContent>
          </Card>
        </Section>
      )}
      <Section title="Agents">
        {agents.length === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Agent</TableHead>
                  <TableHead>Key</TableHead>
                  <TableHead>Scopes</TableHead>
                  <TableHead>Today</TableHead>
                  <TableHead>Last seen</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {agents.map((agent) => (
                  <TableRow key={agent.id}>
                    <TableCell>
                      <Link
                        to="/agents/$name"
                        params={{ name: agent.name }}
                        className="flex flex-col font-medium hover:underline"
                      >
                        {agent.title}
                        <span className="font-normal text-muted-foreground">{agent.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono">
                      {agent.revokedAt ? <Badge variant="outline">Revoked</Badge> : keyShown(agent)}
                    </TableCell>
                    <TableCell>
                      <ScopeBadges agent={agent} />
                    </TableCell>
                    <TableCell>
                      <CapsToday agent={agent} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {lastSeen(agent)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Section>
      {door && (
        <Section title={`The door: ${door.address}`}>
          <ScopesOpen door={door} />
        </Section>
      )}
    </Page>
  );
}
