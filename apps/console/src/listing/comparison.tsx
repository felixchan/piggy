import { fieldTable, type ListingDiff } from "@piggy/listing";
import { Badge } from "@piggy/ui/components/badge";
import { Card, CardContent } from "@piggy/ui/components/card";
import type { ListingVersion } from "../lib/api.ts";
import { counted } from "../lib/format.ts";

const words = (sign: string, list: readonly string[]) =>
  list.length > 0 ? `${sign} ${list.join(", ")}` : null;

/** What the score did between the two: the terms covered, and which came and went. */
function ScoreLine({ diff, a, b }: { diff: ListingDiff; a: number; b: number }) {
  const { score } = diff;
  return (
    <p className="text-sm">
      Version {a} covers {score.before} of {counted(score.of, "term", "terms")}; version {b},{" "}
      {score.after}.{score.gained.length > 0 && ` Gained: ${score.gained.join(", ")}.`}
      {score.lost.length > 0 && ` Lost: ${score.lost.join(", ")}.`}
    </p>
  );
}

function Side({ number, text }: { number: number; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs text-muted-foreground">Version {number}</span>
      <p className="min-h-9 rounded-md bg-muted px-3 py-2 text-sm break-words whitespace-pre-wrap">
        {text || <span className="text-muted-foreground">(empty)</span>}
      </p>
    </div>
  );
}

/** Two versions side by side, field by field, from `diff`. */
export function Comparison({
  a,
  b,
  diff,
}: {
  a: ListingVersion;
  b: ListingVersion;
  diff: ListingDiff;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <ScoreLine diff={diff} a={a.number} b={b.number} />
        {diff.fields.map((change) => (
          <div key={change.field} className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-medium">{fieldTable[change.field].label}</h3>
              {change.changed ? (
                <Badge variant="outline">changed</Badge>
              ) : (
                <span className="text-xs text-muted-foreground">the same</span>
              )}
              {[words("+", change.added), words("−", change.removed)]
                .filter((line) => line !== null)
                .map((line) => (
                  <span key={line} className="font-mono text-xs text-muted-foreground">
                    {line}
                  </span>
                ))}
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <Side number={a.number} text={change.before} />
              <Side number={b.number} text={change.after} />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
