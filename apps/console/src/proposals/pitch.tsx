import { PitchPayload } from "@piggy/outreach";
import { Link } from "@tanstack/react-router";
import { defineProposalView } from "./view.tsx";

/**
 * **A pitch waiting on the owner:** who it goes to, its subject and the
 * agent's words as written. Piggy adds its own first line, the footer and
 * the unsubscribe when it queues it, so they aren't here.
 */
export const pitchProposalView = defineProposalView(PitchPayload, {
  Payload: ({ payload, proposal }) => (
    <div className="flex flex-col gap-2 text-sm">
      <p>
        To{" "}
        {proposal.project ? (
          <Link
            to="/projects/$slug/creators/$id"
            params={{ slug: proposal.project.slug, id: payload.creatorId }}
            className="font-medium underline-offset-4 hover:underline"
          >
            {payload.creatorName}
          </Link>
        ) : (
          <span className="font-medium">{payload.creatorName}</span>
        )}
        <span className="text-muted-foreground">
          {" "}
          · approving queues it for their morning, as the send rules allow
        </span>
      </p>
      <section aria-label="The pitch" className="flex flex-col gap-2 rounded-lg border p-3">
        <p className="font-medium">{payload.subject}</p>
        <p className="whitespace-pre-wrap break-words">{payload.body}</p>
        <p className="text-xs text-muted-foreground">
          Piggy adds its first line ("I'm {proposal.project?.name ?? "the project"}'s AI assistant,
          not a person."), the footer and the unsubscribe.
        </p>
      </section>
    </div>
  ),
  Made: ({ proposal }) =>
    proposal.project ? (
      <Link
        to="/projects/$slug/outreach"
        params={{ slug: proposal.project.slug }}
        className="underline-offset-4 hover:underline"
      >
        Queued, on {proposal.project.name}'s Outreach
      </Link>
    ) : (
      <span>Queued</span>
    ),
});
