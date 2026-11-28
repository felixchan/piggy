import type { ComponentType, ReactNode } from "react";
import type { z } from "zod";
import type { ProposalInfo } from "../lib/api.ts";

/** What the owner changes in a payload on approval: its fields, by name. */
export type Changes = Record<string, unknown>;

/** What a kind's view module gives: its payload shown, and what applying it made. */
export interface TypedProposalView<P> {
  Payload: ComponentType<{ payload: P; proposal: ProposalInfo }>;
  /** What an approved proposal made (its `ref`): a link to it. */
  Made: ComponentType<{ proposal: ProposalInfo; made: string }>;
  /**
   * For a kind whose api allows changes: the fields the owner may change before
   * approving, laid over the payload. Approving then sends them.
   */
  Changes?: ComponentType<{
    payload: P;
    proposal: ProposalInfo;
    changes: Changes;
    onChange: (changes: Changes) => void;
  }>;
  /** For a kind whose approval needs the owner's note: why, in a line; null when it doesn't. */
  noteNeeded?: (payload: P) => string | null;
}

/** The same, as the pages hold it: the payload arrives as JSON and is checked first. */
export interface ProposalView {
  payload: (props: { payload: unknown; proposal: ProposalInfo }) => ReactNode;
  made: (props: { proposal: ProposalInfo; made: string }) => ReactNode;
  /** Why approving needs the owner's note, or null: what the api's kind asks too. */
  noteNeeded: (proposal: ProposalInfo) => string | null;
  /** Null for a kind approved as it is. */
  changes:
    | ((props: {
        proposal: ProposalInfo;
        changes: Changes;
        onChange: (changes: Changes) => void;
      }) => ReactNode)
    | null;
}

/** A payload no view can read, as it came. */
export function RawPayload({ payload }: { payload: unknown }) {
  return (
    <pre className="overflow-x-auto rounded-md bg-muted p-2 text-xs">
      {JSON.stringify(payload, null, 2)}
    </pre>
  );
}

/**
 * Binds a kind's view to the payload's schema: a payload it can't read is
 * shown as it came, never hidden.
 */
export const defineProposalView = <P,>(
  schema: z.ZodType<P>,
  view: TypedProposalView<P>,
): ProposalView => {
  const { Changes } = view;
  return {
    payload: ({ payload, proposal }) => {
      const parsed = schema.safeParse(payload);
      return parsed.success ? (
        <view.Payload payload={parsed.data} proposal={proposal} />
      ) : (
        <RawPayload payload={payload} />
      );
    },
    made: (props) => <view.Made {...props} />,
    noteNeeded: (proposal) => {
      const parsed = schema.safeParse(proposal.payload);
      return parsed.success ? (view.noteNeeded?.(parsed.data) ?? null) : null;
    },
    changes: Changes
      ? (props) => {
          const parsed = schema.safeParse(props.proposal.payload);
          return parsed.success ? <Changes payload={parsed.data} {...props} /> : null;
        }
      : null,
  };
};

/** The view of a kind the console has no module for: the payload as it came, the ref as text. */
export const rawView: ProposalView = {
  payload: ({ payload }) => <RawPayload payload={payload} />,
  made: ({ made }) => <span className="font-mono text-xs">{made}</span>,
  noteNeeded: () => null,
  changes: null,
};
