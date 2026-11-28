import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Summary } from "../lib/api.ts";
import { number } from "../lib/format.ts";
import { asPercent } from "../lib/numbers.ts";

type Ratio = { numerator: number; denominator: number; value: number | null; tooFew: boolean };
export type Freshness = Summary["freshness"][number];
export type DefinitionKey = keyof Summary["definitions"];

/**
 * "4.5%", its fraction beside it, and the mark when the denominator is too
 * few to read. A numerator in money (ARPU's MRR) is written as money.
 */
export function RatioText({
  ratio,
  format = asPercent,
  numerator = number,
}: {
  ratio: Ratio;
  format?: (value: number) => string;
  numerator?: (value: number) => string;
}) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span className="font-medium tabular-nums">
        {ratio.value === null ? "–" : format(ratio.value)}
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">
        {numerator(ratio.numerator)} / {number(ratio.denominator)}
      </span>
      {ratio.tooFew && <TooFew />}
    </span>
  );
}

/** The mark of a rate with too few in its denominator: shown, never hidden. */
export function TooFew() {
  return (
    <span
      title="Too few in the denominator to read"
      className="rounded-sm bg-muted px-1 text-[0.65rem] font-medium uppercase tracking-wide text-muted-foreground"
    >
      too few
    </span>
  );
}

/** The one line of a number's definition, beside it. */
export function Defined({
  definitions,
  definition,
  children,
}: {
  definitions: Summary["definitions"];
  definition: DefinitionKey | null;
  children?: ReactNode;
}) {
  if (definition === null) return null;
  return (
    <p className="text-xs text-muted-foreground">
      {definitions[definition].sentence}
      {children}
    </p>
  );
}

/** Where a project's connections are kept. */
export function ConnectionsLink({ slug, children }: { slug: string; children: ReactNode }) {
  return (
    <Link
      to="/projects/$slug"
      params={{ slug }}
      hash="connections"
      className="underline underline-offset-2 hover:text-foreground"
    >
      {children}
    </Link>
  );
}

/**
 * What stands in for a number no source gave: "Not connected" when its
 * source has never imported, with the way to connect it; "No data" when
 * it has and the ledger holds nothing for it. Never a zero.
 */
export function Unknown({
  slug,
  source,
  freshness,
}: {
  slug: string;
  source: string | null;
  freshness: readonly Freshness[];
}) {
  const from = freshness.find((f) => f.source === source);
  if (from?.lastImport) return <span className="text-muted-foreground">No data</span>;
  return (
    <span className="text-muted-foreground">
      <ConnectionsLink slug={slug}>Not connected</ConnectionsLink>
    </span>
  );
}

/** "from RevenueCat's charts", for a number standing in for events the ledger can't see. */
export function ChartsNote({
  basis,
  source,
  freshness,
}: {
  basis: string;
  source: string | null;
  freshness: readonly Freshness[];
}) {
  if (basis !== "charts") return null;
  const title = freshness.find((f) => f.source === source)?.title ?? "its source";
  return <span className="text-xs text-muted-foreground">from {title}'s charts</span>;
}

/** "App Store Connect and RevenueCat": names in a sentence. */
export const listed = (names: readonly string[]): string =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** The sources of these that have never imported, by title; empty when any one has. */
export const neverImported = (
  sources: readonly (string | null)[],
  freshness: readonly Freshness[],
): string[] => {
  const read = freshness.filter((f) => sources.includes(f.source));
  return read.length > 0 && read.every((f) => f.lastImport === null)
    ? read.map((f) => f.title)
    : [];
};

/**
 * A section's one line while nothing fills it: what does, and the way to
 * connect it. Never a made-up number.
 */
export function EmptyLine({
  slug,
  what,
  titles,
}: {
  slug: string;
  what: string;
  titles: readonly string[];
}) {
  return (
    <p className="text-sm text-muted-foreground">
      {listed(titles)} {titles.length === 1 ? "fills" : "fill"} {what}, and nothing is imported yet.{" "}
      <ConnectionsLink slug={slug}>Connect {titles.length === 1 ? "it" : "them"}</ConnectionsLink>.
    </p>
  );
}
