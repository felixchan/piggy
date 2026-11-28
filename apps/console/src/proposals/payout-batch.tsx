import { DEFAULT_CURRENCY } from "@piggy/core";
import { carryReasons, PayoutBatchPayload, storeCheckVerdicts } from "@piggy/creators";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ProposalInfo } from "../lib/api.ts";
import { cents } from "../lib/creators.ts";
import { number } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";
import { CheckCard } from "../payouts/check.tsx";
import { defineProposalView } from "./view.tsx";

/** A creator's name, linked to their page in the proposal's project. */
function CreatorLink({ proposal, id, name }: { proposal: ProposalInfo; id: string; name: string }) {
  return proposal.project ? (
    <Link
      to="/projects/$slug/creators/$id"
      params={{ slug: proposal.project.slug, id }}
      className="underline-offset-4 hover:underline"
    >
      {name}
    </Link>
  ) : (
    <span>{name}</span>
  );
}

/** How a payout is sent, by its method's title in the project's provider, read from its program. */
function Method({ proposal, method }: { proposal: ProposalInfo; method: string }) {
  const { data } = useQuery({
    ...queries.program(proposal.project?.slug ?? ""),
    enabled: proposal.project !== null,
  });
  return <span>{data?.provider.methods[method]?.title ?? method}</span>;
}

/**
 * The month's batch: each creator's payout with its lines and how it is
 * sent, what carries and why, then the check. Over the check's threshold,
 * approving needs the owner's note.
 */
export const payoutBatchProposalView = defineProposalView(PayoutBatchPayload, {
  Payload: ({ payload, proposal }) => {
    const currency = proposal.project?.currency ?? DEFAULT_CURRENCY;
    return (
      <div className="flex flex-col gap-3 text-sm">
        <div className="rounded-lg border">
          <Table aria-label="The batch's payouts">
            <TableHeader>
              <TableRow>
                <TableHead>Creator</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead className="text-right">Lines</TableHead>
                <TableHead>Method</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payload.payouts.map((payout) => (
                <TableRow key={payout.creatorId}>
                  <TableCell>
                    <CreatorLink
                      proposal={proposal}
                      id={payout.creatorId}
                      name={payout.creatorName}
                    />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {cents(payout.amountCents, currency)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(payout.lineIds.length)}
                  </TableCell>
                  <TableCell>
                    <Method proposal={proposal} method={payout.paymentMethod} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {payload.carried.length > 0 && (
          <ul aria-label="Carried to a later batch" className="flex flex-col gap-1">
            {payload.carried.map((balance) => (
              <li key={balance.creatorId} className="flex flex-wrap gap-x-2">
                <CreatorLink
                  proposal={proposal}
                  id={balance.creatorId}
                  name={balance.creatorName}
                />
                <span className="tabular-nums">{cents(balance.amountCents, currency)}</span>
                <span className="text-muted-foreground">
                  carries: {balance.reason ?? carryReasons[balance.why].title}
                </span>
              </li>
            ))}
          </ul>
        )}
        <CheckCard check={payload.check} money={{ currency }} />
      </div>
    );
  },
  Made: ({ proposal }) =>
    proposal.project ? (
      <Link
        to="/projects/$slug/payouts"
        params={{ slug: proposal.project.slug }}
        className="underline-offset-4 hover:underline"
      >
        {proposal.project.name}'s payouts
      </Link>
    ) : (
      <span>Approved</span>
    ),
  noteNeeded: (payload) =>
    storeCheckVerdicts[payload.check.verdict].needsNote
      ? "Required: the check is over its threshold. Say why the batch is right."
      : null,
});
