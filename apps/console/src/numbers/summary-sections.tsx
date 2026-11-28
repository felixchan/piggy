import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@piggy/ui/components/card";
import { ArrowDownIcon, ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Section } from "../components/page.tsx";
import type { Summary } from "../lib/api.ts";
import { ago, dayLabel, number } from "../lib/format.ts";
import { asMoney, missingSentence } from "../lib/numbers.ts";
import {
  ChartsNote,
  ConnectionsLink,
  Defined,
  EmptyLine,
  type Freshness,
  neverImported,
  RatioText,
  Unknown,
} from "./parts.tsx";

/** Freshness, first: one line per source, what the ledger has from it and since when. */
export function FreshnessSection({ slug, summary }: { slug: string; summary: Summary }) {
  return (
    <Section title="Freshness">
      <ul aria-label="Freshness" className="flex flex-col gap-1 text-sm">
        {summary.freshness.map((source) => (
          <FreshnessLine key={source.source} slug={slug} source={source} />
        ))}
      </ul>
    </Section>
  );
}

function FreshnessLine({ slug, source }: { slug: string; source: Freshness }) {
  const missing = missingSentence(source.title, source.missing);
  return (
    <li aria-label={source.title} className="flex flex-col">
      {source.lastImport ? (
        <span>
          <span className="font-medium">{source.title}</span>
          {source.through ? `, through ${dayLabel(source.through)}` : ", nothing in the ledger yet"}
          <span className="text-muted-foreground">
            {source.lastImport.finishedAt && ` · imported ${ago(source.lastImport.finishedAt)}`}
          </span>
        </span>
      ) : (
        <span>
          <span className="font-medium">{source.title}</span>
          <span className="text-muted-foreground">
            {" "}
            has never imported. <ConnectionsLink slug={slug}>Connect it</ConnectionsLink>.
          </span>
        </span>
      )}
      {missing && <span className="text-xs text-muted-foreground">{missing}</span>}
    </li>
  );
}

/** The funnel: five steps across, and between each pair the rate, its fraction and its mark. */
export function FunnelSection({ slug, summary }: { slug: string; summary: Summary }) {
  const { funnel, freshness, definitions } = summary;
  const empty = neverImported(
    funnel.map((step) => step.source),
    freshness,
  );
  return (
    <Section title="Funnel">
      {empty.length > 0 ? (
        <EmptyLine slug={slug} what="the funnel" titles={empty} />
      ) : (
        <ol
          aria-label="Funnel"
          className="flex flex-col gap-2 lg:grid lg:grid-cols-[repeat(4,minmax(0,1fr)_6rem)_minmax(0,1fr)] lg:gap-x-1"
        >
          {funnel.map((step, index) => (
            <li key={step.key} className="flex flex-col gap-2 lg:contents">
              {index > 0 && (
                <div className="flex items-center gap-2 px-1 text-sm lg:flex-col lg:justify-center lg:gap-1 lg:text-center">
                  <span className="sr-only">{`${step.title} from ${funnel[index - 1]?.title}:`}</span>
                  <ArrowDownIcon className="size-4 shrink-0 text-muted-foreground lg:hidden" />
                  <ArrowRightIcon className="hidden size-4 text-muted-foreground lg:block" />
                  {step.fromPrevious ? (
                    <RatioText ratio={step.fromPrevious} />
                  ) : (
                    <span className="text-muted-foreground">–</span>
                  )}
                  <Defined definitions={definitions} definition={step.rateDefinition} />
                </div>
              )}
              <Card size="sm" aria-label={step.title}>
                <CardHeader>
                  <CardDescription>{step.title}</CardDescription>
                  <CardTitle className="text-2xl tabular-nums">
                    {step.count === null ? (
                      <Unknown slug={slug} source={step.source} freshness={freshness} />
                    ) : (
                      number(step.count)
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1">
                  <ChartsNote basis={step.basis} source={step.source} freshness={freshness} />
                  <Defined definitions={definitions} definition={step.definition} />
                </CardContent>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

type Figures = Summary["subscriptions"];
type FigureKey = "active" | "activeTrials" | "mrr" | "churn" | "arpu" | "ltvEstimate";

/**
 * How each of the six numbers is written, money in the project's currency,
 * or null when it is unknown. A rate keeps its fraction.
 */
const figureViews: {
  key: FigureKey;
  show: (figures: Figures, money: (value: number) => string) => ReactNode | null;
}[] = [
  { key: "active", show: ({ active }) => (active.value === null ? null : number(active.value)) },
  {
    key: "activeTrials",
    show: ({ activeTrials: { value } }) => (value === null ? null : number(value)),
  },
  { key: "mrr", show: ({ mrr: { value } }, money) => (value === null ? null : money(value)) },
  { key: "churn", show: ({ churn: { value } }) => (value ? <RatioText ratio={value} /> : null) },
  {
    key: "arpu",
    show: ({ arpu: { value } }, money) =>
      value ? <RatioText ratio={value} format={money} numerator={money} /> : null,
  },
  {
    key: "ltvEstimate",
    show: ({ ltvEstimate: { value } }, money) =>
      value === null ? null : value.value === null ? "–" : money(value.value),
  },
];

/** Subscriptions now: six numbers at the window's end, each with its definition beneath. */
export function SubscriptionsSection({ slug, summary }: { slug: string; summary: Summary }) {
  const { subscriptions, freshness, definitions } = summary;
  const empty = neverImported(
    figureViews.map(({ key }) => subscriptions[key].source),
    freshness,
  );
  return (
    <Section title={`Subscriptions on ${dayLabel(summary.window.until)}`}>
      {empty.length > 0 ? (
        <EmptyLine slug={slug} what="the subscriptions" titles={empty} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {figureViews.map(({ key, show }) => {
            const figure = subscriptions[key];
            const shown = show(subscriptions, (value) => asMoney(value, summary.currency));
            const title = definitions[figure.definition].title;
            return (
              <Card key={key} size="sm" aria-label={title}>
                <CardHeader>
                  <CardDescription>{title}</CardDescription>
                  <CardTitle className="text-xl tabular-nums">
                    {shown ?? <Unknown slug={slug} source={figure.source} freshness={freshness} />}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-1">
                  <ChartsNote basis={figure.basis} source={figure.source} freshness={freshness} />
                  <Defined definitions={definitions} definition={figure.definition} />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </Section>
  );
}
