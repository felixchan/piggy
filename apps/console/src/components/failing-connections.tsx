import { ProjectDot } from "@piggy/ui/components/project-dot";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { Link } from "@tanstack/react-router";
import type { FailingConnection } from "../lib/api.ts";
import { ago } from "../lib/format.ts";

/** Connections whose last check failed, each linked to its project's Connections. */
export function FailingConnections({ connections }: { connections: FailingConnection[] }) {
  return (
    <div className="rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Project</TableHead>
            <TableHead>Connection</TableHead>
            <TableHead>What's wrong</TableHead>
            <TableHead>Checked</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {connections.map((connection) => (
            <TableRow key={`${connection.project.slug}/${connection.kind}`}>
              <TableCell>
                <Link
                  to="/projects/$slug"
                  params={{ slug: connection.project.slug }}
                  className="flex items-center gap-2 whitespace-nowrap font-medium hover:underline"
                >
                  <ProjectDot hue={connection.project.hue} />
                  {connection.project.name}
                </Link>
              </TableCell>
              <TableCell className="whitespace-nowrap">{connection.title}</TableCell>
              <TableCell className="min-w-64 whitespace-normal text-destructive">
                {connection.lastError}
              </TableCell>
              <TableCell className="whitespace-nowrap text-muted-foreground">
                {connection.lastCheckedAt ? ago(connection.lastCheckedAt) : "–"}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
