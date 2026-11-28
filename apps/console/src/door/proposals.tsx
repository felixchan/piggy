import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Field, FieldDescription, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { api, type ProposalInfo, read, reasonOf } from "../lib/api.ts";
import { proposalBadges } from "../lib/door.ts";
import { ago } from "../lib/format.ts";
import { proposalViewOf } from "../proposals/index.ts";
import type { Changes } from "../proposals/view.tsx";

/** Who proposed it and for which project, in one line. */
function Origin({ proposal }: { proposal: ProposalInfo }) {
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
      <span>
        From {proposal.agent?.title ?? (proposal.proposedBy === null ? "Piggy" : "an agent")}
      </span>
      <span aria-hidden>·</span>
      {proposal.project ? (
        <span className="flex items-center gap-1.5">
          <ProjectDot hue={proposal.project.hue} />
          {proposal.project.name}
        </span>
      ) : (
        <span>No project</span>
      )}
    </span>
  );
}

/**
 * A proposal waiting on the owner: its summary, its agent and project, its
 * payload by its kind's view, when it expires, and Approve or Decline with
 * an optional note.
 */
export function WaitingProposal({ proposal }: { proposal: ProposalInfo }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [changes, setChanges] = useState<Changes>({});
  const changed = Object.keys(changes).length > 0;
  const view = proposalViewOf(proposal.kind);
  const noteNeeded = view.noteNeeded(proposal);
  const decide = useMutation({
    mutationFn: (how: "approve" | "decline") =>
      read(
        api.proposals[":id"][how].$post({
          param: { id: proposal.id },
          json: { note, changes: how === "approve" && changed ? changes : null },
        }),
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["proposals"] }),
  });
  const noteId = `note-${proposal.id}`;
  return (
    <li aria-label={proposal.summary} className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge variant="secondary">{proposal.kindTitle}</Badge>
        <span className="font-medium">{proposal.summary}</span>
        <span className="ml-auto text-muted-foreground">expires {ago(proposal.expiresAt)}</span>
      </div>
      <Origin proposal={proposal} />
      <view.payload payload={proposal.payload} proposal={proposal} />
      {view.changes && <view.changes proposal={proposal} changes={changes} onChange={setChanges} />}
      <div className="flex flex-wrap items-end gap-2">
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor={noteId}>Note</FieldLabel>
          <Input
            id={noteId}
            value={note}
            placeholder={noteNeeded === null ? "Optional" : "Required"}
            aria-required={noteNeeded !== null}
            onChange={(event) => setNote(event.target.value)}
          />
          {noteNeeded && <FieldDescription>{noteNeeded}</FieldDescription>}
        </Field>
        <Button
          disabled={decide.isPending || (noteNeeded !== null && note.trim() === "")}
          onClick={() => decide.mutate("approve")}
        >
          {decide.isPending && decide.variables === "approve" ? <Spinner /> : <CheckIcon />}
          {changed ? "Approve with changes" : "Approve"}
        </Button>
        <Button
          variant="outline"
          disabled={decide.isPending}
          onClick={() => decide.mutate("decline")}
        >
          <XIcon />
          Decline
        </Button>
      </div>
      {decide.error && <p className="text-destructive">{reasonOf(decide.error)}</p>}
    </li>
  );
}

/** A decided proposal: its status, when, the owner's note, and what applying made or why it failed. */
export function DecidedProposal({ proposal }: { proposal: ProposalInfo }) {
  const badge = proposalBadges[proposal.status];
  const view = proposalViewOf(proposal.kind);
  return (
    <li aria-label={proposal.summary} className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <span className="font-medium">{proposal.summary}</span>
        <span className="ml-auto text-muted-foreground">
          {proposal.decidedAt ? ago(proposal.decidedAt) : `expired ${ago(proposal.expiresAt)}`}
        </span>
      </div>
      <Origin proposal={proposal} />
      {proposal.note && <p>Note: {proposal.note}</p>}
      {proposal.status === "approved" && proposal.ref && (
        <view.made proposal={proposal} made={proposal.ref} />
      )}
      {proposal.error && <p className="text-destructive">{proposal.error}</p>}
    </li>
  );
}
