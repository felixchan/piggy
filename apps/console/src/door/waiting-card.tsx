import { Button } from "@piggy/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@piggy/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { counted } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";

const SHOWN = 3;

/** Home's card: how many proposals wait on the owner, the newest few, and the way to them. */
export function WaitingCard() {
  const proposals = useQuery(queries.proposals()).data ?? [];
  const waiting = proposals.filter((p) => p.status === "waiting");
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Waiting on you</CardTitle>
        <CardDescription>
          {waiting.length === 0
            ? "No proposal waits on you."
            : `${counted(waiting.length, "proposal waits", "proposals wait")} on you.`}
        </CardDescription>
        <CardAction>
          <Button variant="link" size="sm" render={<Link to="/waiting" />}>
            Open
          </Button>
        </CardAction>
      </CardHeader>
      {waiting.length > 0 && (
        <CardContent>
          <ul className="flex flex-col gap-1 text-sm">
            {waiting.slice(0, SHOWN).map((proposal) => (
              <li key={proposal.id} className="truncate">
                <span className="text-muted-foreground">{proposal.agent?.title}: </span>
                {proposal.summary}
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  );
}
