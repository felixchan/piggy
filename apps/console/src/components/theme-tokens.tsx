import { portalTokens, type Theme } from "@piggy/core";
import { Card, CardContent } from "@piggy/ui/components/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { day } from "../lib/format.ts";

/**
 * **The project's theme, read-only**: the tokens its
 * creators' portal is drawn in, each with what the portal draws with it,
 * and where they were read from. A change is a commit to its file in
 * `portal/<slug>/`, read by the seed; never an edit here.
 */
export function ThemeTokens({ theme }: { theme: Theme | null }) {
  if (theme === null) {
    return (
      <p className="text-sm text-muted-foreground">
        No theme yet: the portal draws this project's pages in the browser's own colours and faces.
      </p>
    );
  }
  return (
    <Card className="max-w-3xl" aria-label="The portal's theme">
      <CardContent className="flex flex-col gap-3 text-sm">
        <p className="text-muted-foreground">
          Read from {theme.source}, {day(theme.readOn)}. {theme.fonts.length} font faces.
        </p>
        <Table aria-label="Theme tokens">
          <TableHeader>
            <TableRow>
              <TableHead>Token</TableHead>
              <TableHead>Value</TableHead>
              <TableHead className="hidden sm:table-cell">What it draws</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Object.entries(portalTokens).map(([name, use]) => (
              <TableRow key={name}>
                <TableCell className="font-mono text-xs">{name}</TableCell>
                <TableCell className="max-w-64 truncate font-mono text-xs">
                  {theme.tokens[name] ?? "—"}
                </TableCell>
                <TableCell className="hidden text-muted-foreground sm:table-cell">{use}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
