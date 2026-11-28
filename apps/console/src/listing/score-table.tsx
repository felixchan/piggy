import type { StorefrontCode } from "@piggy/core";
import type { Score, TermScore } from "@piggy/listing";
import { Badge } from "@piggy/ui/components/badge";
import { createColumnHelper } from "@tanstack/react-table";
import { Crowding, position, RunCell } from "../board/board-table.tsx";
import { type Columns, DataTable, type features } from "../components/data-table.tsx";

const helper = createColumnHelper<typeof features, TermScore>();

const placeIn = (score: TermScore, country: StorefrontCode) =>
  score.places.find((place) => place.country === country);

/** For each of the listing's countries, the board's two columns beside the term. */
const countryColumns = (country: StorefrontCode): Columns<TermScore> => [
  helper.display({
    id: `store-${country}`,
    header: `Store suggests · ${country}`,
    cell: ({ row }) => {
      const place = placeIn(row.original, country);
      return place ? <RunCell cell={place.store}>{position}</RunCell> : null;
    },
  }),
  helper.display({
    id: `crowding-${country}`,
    header: `Crowding · ${country}`,
    cell: ({ row }) => {
      const place = placeIn(row.original, country);
      return place ? (
        <RunCell cell={place.crowding}>{(value) => <Crowding value={value} />}</RunCell>
      ) : null;
    },
  }),
];

const columnsFor = (countries: readonly StorefrontCode[]): Columns<TermScore> => [
  helper.display({
    id: "term",
    header: "Term",
    cell: ({ row }) => <span className="font-medium whitespace-nowrap">{row.original.term}</span>,
    meta: { pinned: true },
  }),
  helper.display({
    id: "searched",
    header: "Searched",
    cell: ({ row }) =>
      row.original.covered ? (
        <Badge variant="secondary">Covered</Badge>
      ) : (
        <Badge variant="destructive">Missing {row.original.missing.join(", ")}</Badge>
      ),
  }),
  ...countries.flatMap(countryColumns),
];

/** The score: each term, whether the listing is found by it, and its demand in each country. */
export function ScoreTable({
  score,
  countries,
}: {
  score: Score;
  countries: readonly StorefrontCode[];
}) {
  return (
    <DataTable
      columns={columnsFor(countries)}
      data={score.terms}
      empty="No terms yet: add them to the project's context, or from the term board."
    />
  );
}
