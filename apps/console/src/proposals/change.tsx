import { NewChange } from "@piggy/core";
import { Badge } from "@piggy/ui/components/badge";
import { Link } from "@tanstack/react-router";
import { kindTitles } from "../lib/changes.ts";
import { shortDay } from "../lib/format.ts";
import { defineProposalView } from "./view.tsx";

/** A change proposed: its day, kind, title and note; approved, a link to the project's Changes. */
export const changeProposalView = defineProposalView(NewChange, {
  Payload: ({ payload }) => (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground tabular-nums">{shortDay(payload.day)}</span>
        <Badge variant="secondary">{kindTitles[payload.kind]}</Badge>
        <span className="font-medium">{payload.title}</span>
      </div>
      {payload.note && <p className="text-muted-foreground">{payload.note}</p>}
    </div>
  ),
  Made: ({ proposal }) =>
    proposal.project ? (
      <Link
        to="/projects/$slug/changes"
        params={{ slug: proposal.project.slug }}
        search={{ project: proposal.project.slug }}
        className="underline-offset-4 hover:underline"
      >
        Recorded on {proposal.project.name}'s Changes
      </Link>
    ) : (
      <span>Recorded</span>
    ),
});
