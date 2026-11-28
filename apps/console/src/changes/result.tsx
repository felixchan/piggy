import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type ExperimentInfo, read } from "../lib/api.ts";
import {
  filterLine,
  overlapLine,
  points,
  pointsRange,
  rateTitles,
  reasonSentences,
  span,
  verdictBadges,
} from "../lib/changes.ts";
import { counted } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";
import { RatioText } from "../numbers/parts.tsx";

/** One side's rate, its days, and how many of them have data. */
function SideFigure({ label, side }: { label: string; side: ExperimentInfo["result"]["before"] }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">
        {label}, {span(side)}
      </dt>
      <dd>{side.rate ? <RatioText ratio={side.rate} /> : "–"}</dd>
      <dd className="text-xs text-muted-foreground">
        {counted(side.daysWithData, "day", "days")} of {side.days} with data
      </dd>
    </div>
  );
}

/**
 * An experiment's answer: the verdict as a badge and why, the two fractions,
 * the difference and its interval, the days of data, any other change inside
 * its days, and the caveat every result carries.
 */
export function ExperimentResult({
  slug,
  experiment,
  minReadable,
}: {
  slug: string;
  experiment: ExperimentInfo;
  minReadable: number;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation({
    mutationFn: () =>
      read(
        api.projects[":slug"].experiments[":id"].$delete({ param: { slug, id: experiment.id } }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queries.changes(slug).queryKey }),
  });
  const { result } = experiment;
  const badge = verdictBadges[result.verdict];
  const notes = [filterLine(result.filter), overlapLine(result.others)].filter(Boolean);

  return (
    <li aria-label={experiment.question} className="flex flex-col gap-3 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-medium">{experiment.question}</p>
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <Button
          className="ml-auto"
          variant="ghost"
          size="sm"
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(`Remove the question "${experiment.question}"?`)) remove.mutate();
          }}
        >
          Remove
        </Button>
      </div>
      <p className="text-muted-foreground">
        {rateTitles[result.rate]}, {experiment.days} days a side, {experiment.settle} left out.{" "}
        {reasonSentences[result.reason](result, minReadable)}
      </p>
      <dl className="grid gap-3 sm:grid-cols-3">
        <SideFigure label="Before" side={result.before} />
        <SideFigure label="After" side={result.after} />
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Difference, with its 95% interval</dt>
          <dd className="font-medium tabular-nums">
            {result.difference === null ? "–" : points(result.difference)}
          </dd>
          <dd className="text-xs text-muted-foreground tabular-nums">
            {result.interval ? pointsRange(result.interval) : "No interval without both sides"}
          </dd>
        </div>
      </dl>
      {notes.map((note) => (
        <p key={note} className="text-muted-foreground">
          {note}
        </p>
      ))}
      <p className="text-xs text-muted-foreground">{result.caveat}</p>
    </li>
  );
}
