import { Button } from "@piggy/ui/components/button";
import {
  Card,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@piggy/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Page } from "../../../components/page.tsx";
import { useChosenProject } from "../../../lib/chosen-project.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/tools/")({ component: Tools });

function Tools() {
  const { slug } = useChosenProject();
  const { data: tools = [] } = useQuery(queries.tools(slug));
  return (
    <Page title="Tools" description="Every tool, usable with or without a project.">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((tool) => (
          <Card key={tool.id}>
            <CardHeader>
              <CardTitle>{tool.title}</CardTitle>
              <CardDescription>{tool.summary}</CardDescription>
            </CardHeader>
            <CardFooter>
              <Button render={<Link to="/tools/$toolId" params={{ toolId: tool.id }} />}>
                Open
              </Button>
            </CardFooter>
          </Card>
        ))}
      </div>
    </Page>
  );
}
