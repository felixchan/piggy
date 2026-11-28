import { DEFAULT_CURRENCY } from "@piggy/core";
import {
  DealPayload,
  type DealTerms,
  type FreePeriod,
  freePeriodKeys,
  freePeriods,
} from "@piggy/creators";
import { Badge } from "@piggy/ui/components/badge";
import { Field, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Choice } from "../components/choice.tsx";
import type { ProposalInfo } from "../lib/api.ts";
import { cents, channelLine, share } from "../lib/creators.ts";
import { queries } from "../lib/queries.ts";
import { type Changes, defineProposalView } from "./view.tsx";

const NO_FEE = "none";

/** Each number of a deal: its name, how it reads, and how the program's menu reads it. */
/** One number of a deal: its key, its name, and how it reads in the project's currency. */
interface Term {
  key: keyof DealTerms;
  title: string;
  text: (t: DealTerms, currency: string) => string;
}

const terms: readonly Term[] = [
  { key: "shareBps", title: "Share", text: (t: DealTerms) => share(t.shareBps) },
  { key: "windowMonths", title: "Window", text: (t: DealTerms) => `${t.windowMonths} months` },
  {
    key: "freePeriod",
    title: "Free period",
    text: (t: DealTerms) => freePeriods[t.freePeriod].title,
  },
  {
    key: "feeCents",
    title: "Fee",
    text: (t: DealTerms, currency: string) =>
      t.feeCents === null ? "None" : cents(t.feeCents, currency),
  },
];

/** The creator the deal is with, and where they post, read from their page. */
function Creator({
  proposal,
  creatorId,
  name,
}: {
  proposal: ProposalInfo;
  creatorId: string;
  name: string;
}) {
  const slug = proposal.project?.slug ?? "";
  const page = useQuery({ ...queries.creator(slug, creatorId), enabled: slug !== "" }).data;
  return (
    <div className="flex flex-col gap-1">
      <Link
        to="/projects/$slug/creators/$id"
        params={{ slug, id: creatorId }}
        className="font-medium underline-offset-4 hover:underline"
      >
        {name}
      </Link>
      {page?.channels.map((channel) => (
        <span key={channel.id} className="text-muted-foreground">
          {channelLine(channel)}
        </span>
      ))}
    </div>
  );
}

/** The program's menu as each number reads it, to set the deal against. */
const useMenu = (proposal: ProposalInfo) => {
  const slug = proposal.project?.slug ?? "";
  return useQuery({ ...queries.program(slug), enabled: slug !== "" }).data?.program;
};

/**
 * A deal proposed: the creator and their channels, then each number beside
 * the program's own, and the word the creator chooses; approved, a link to the creator's
 * page. The owner may change the numbers on approval.
 */
export const dealProposalView = defineProposalView(DealPayload, {
  Payload: ({ payload, proposal }) => {
    const menu = useMenu(proposal);
    const currency = proposal.project?.currency ?? DEFAULT_CURRENCY;
    return (
      <div className="flex flex-col gap-3 text-sm">
        <Creator proposal={proposal} creatorId={payload.creatorId} name={payload.creatorName} />
        <dl
          aria-label="The deal against the menu"
          className="grid grid-cols-2 gap-3 sm:grid-cols-5"
        >
          {terms.map((term) => (
            <div key={term.key} className="flex flex-col">
              <dt className="text-xs text-muted-foreground">{term.title}</dt>
              <dd className="font-medium tabular-nums">{term.text(payload, currency)}</dd>
              {menu && (
                <dd className="text-xs text-muted-foreground">
                  menu:{" "}
                  {term.key === "feeCents"
                    ? ["none", ...menu.feeMenuCents.map((fee) => cents(fee, currency))].join(" · ")
                    : term.text({ ...menu, feeCents: null }, currency)}
                </dd>
              )}
            </div>
          ))}
          <div className="flex flex-col">
            <dt className="text-xs text-muted-foreground">Word</dt>
            <dd>
              <Badge variant="outline">the creator chooses it</Badge>
            </dd>
          </div>
        </dl>
      </div>
    );
  },
  Made: ({ proposal }) => {
    const deal = DealPayload.safeParse(proposal.payload);
    return proposal.project && deal.success ? (
      <Link
        to="/projects/$slug/creators/$id"
        params={{ slug: proposal.project.slug, id: deal.data.creatorId }}
        className="underline-offset-4 hover:underline"
      >
        {deal.data.creatorName}'s deal, on their page
      </Link>
    ) : (
      <span>Made</span>
    );
  },
  Changes: ({ payload, proposal, changes, onChange }) => {
    const id = (key: string) => `deal-${proposal.id}-${key}`;
    const now = { ...payload, ...changes } as DealTerms;
    /** Sets one number; back to what was proposed, it is no change. */
    const set = <K extends keyof DealTerms>(key: K, value: DealTerms[K]) => {
      const { [key]: _, ...rest } = changes as Changes;
      onChange(value === payload[key] ? rest : { ...rest, [key]: value });
    };
    return (
      <fieldset aria-label="Change the numbers" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field>
          <FieldLabel htmlFor={id("share")}>Share, bps</FieldLabel>
          <Input
            id={id("share")}
            type="number"
            inputMode="numeric"
            value={String(now.shareBps)}
            onChange={(event) => set("shareBps", Number(event.target.value))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={id("window")}>Window, months</FieldLabel>
          <Input
            id={id("window")}
            type="number"
            inputMode="numeric"
            value={String(now.windowMonths)}
            onChange={(event) => set("windowMonths", Number(event.target.value))}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={id("free")}>Free period</FieldLabel>
          <Choice<FreePeriod>
            id={id("free")}
            label="Free period"
            value={now.freePeriod}
            options={freePeriodKeys.map((key) => ({ value: key, label: freePeriods[key].title }))}
            onChange={(value) => set("freePeriod", value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={id("fee")}>Fee, cents</FieldLabel>
          <Input
            id={id("fee")}
            type="number"
            inputMode="numeric"
            placeholder={NO_FEE}
            value={now.feeCents === null ? "" : String(now.feeCents)}
            onChange={(event) =>
              set("feeCents", event.target.value === "" ? null : Number(event.target.value))
            }
          />
        </Field>
      </fieldset>
    );
  },
});
