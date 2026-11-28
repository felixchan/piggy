import { appStoreApp } from "@piggy/tool-appstore-app";
import {
  type Crowding,
  compare,
  crowding,
  type SearchApp,
  type SearchOutput,
} from "@piggy/tool-appstore-search";
import { Avatar, AvatarFallback, AvatarImage } from "@piggy/ui/components/avatar";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { Link } from "@tanstack/react-router";
import { useCompetitors } from "../../lib/competitors.ts";
import { moveLabel, number, price } from "../../lib/format.ts";
import type { ResultViewProps } from "../view.tsx";

/** What this tool cannot see, said once on every result. */
const LIMITS =
  "The order is Apple's search api's, which only approximates the App Store's own ranking; the api returns no subtitles.";

const crowdingLine = (c: Crowding) =>
  c.medianRatingCount === null
    ? "Apple returned no apps for this term."
    : `Of the top ${c.top}, ${c.established} have ${number(c.threshold)} or more ratings; the median has ${number(Math.round(c.medianRatingCount))}.`;

/**
 * Where a row leads: the app's own listing in the run's country, and, while
 * a project is chosen, into that project's competitors.
 */
function RowActions({
  app,
  country,
  competitors,
}: {
  app: SearchApp;
  country: SearchOutput["country"];
  competitors: ReturnType<typeof useCompetitors>;
}) {
  const appStoreId = String(app.appId);
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        render={
          <Link
            to="/tools/$toolId"
            params={{ toolId: appStoreApp.id }}
            search={(prev) => ({ ...prev, input: { appId: appStoreId, country } })}
          />
        }
      >
        Listing
      </Button>
      {competitors &&
        (competitors.has(appStoreId) ? (
          <Badge variant="secondary">Competitor</Badge>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={competitors.adding === appStoreId}
            onClick={() => competitors.add({ appStoreId, name: app.name })}
          >
            Add to competitors
          </Button>
        ))}
    </div>
  );
}

export function ResultView({ output, previous }: ResultViewProps<SearchOutput>) {
  const competitors = useCompetitors();
  const moves = previous ? compare(previous, output) : [];
  const moveOf = new Map(moves.map((m) => [m.appId, m.move]));
  const gone = moves.filter((m) => m.move.kind === "gone");

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">{crowdingLine(crowding(output))}</p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10 text-right">#</TableHead>
            <TableHead>App</TableHead>
            <TableHead>Seller</TableHead>
            <TableHead className="text-right">Rating</TableHead>
            <TableHead className="text-right">Ratings</TableHead>
            <TableHead className="text-right">Price</TableHead>
            {previous && <TableHead className="text-right">Move</TableHead>}
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {output.apps.map((app) => (
            <TableRow key={app.appId}>
              <TableCell className="text-right font-mono text-muted-foreground tabular-nums">
                {app.rank}
              </TableCell>
              <TableCell>
                <a
                  href={app.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-w-48 items-center gap-2 hover:underline"
                >
                  <Avatar className="rounded-md after:rounded-md">
                    <AvatarImage src={app.iconUrl} alt="" className="rounded-md" />
                    <AvatarFallback className="rounded-md">{app.name.slice(0, 1)}</AvatarFallback>
                  </Avatar>
                  <span className="font-medium">{app.name}</span>
                </a>
              </TableCell>
              <TableCell className="text-muted-foreground">{app.seller}</TableCell>
              <TableCell className="text-right tabular-nums">
                {app.rating === null ? "–" : app.rating.toFixed(1)}
              </TableCell>
              <TableCell className="text-right tabular-nums">{number(app.ratingCount)}</TableCell>
              <TableCell className="text-right">{price(app.price, app.currency)}</TableCell>
              {previous && (
                <TableCell className="text-right font-mono tabular-nums">
                  {moveLabel(moveOf.get(app.appId))}
                </TableCell>
              )}
              <TableCell>
                <RowActions app={app} country={output.country} competitors={competitors} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {gone.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Gone since the last run: {gone.map((m) => m.name).join(", ")}.
        </p>
      )}
      <p className="text-xs text-muted-foreground">{LIMITS}</p>
    </div>
  );
}
