import { Button } from "@piggy/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { Page } from "../../../components/page.tsx";
import { WatchTable } from "../../../components/watch-table.tsx";
import { useChosenProject } from "../../../lib/chosen-project.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/watches/")({ component: Watches });

function Watches() {
  const { slug, project } = useChosenProject();
  const { data: watches = [] } = useQuery(queries.watches(slug));
  return (
    <Page
      title="Watches"
      description={
        project
          ? `${project.name}'s saved runs on a schedule.`
          : "Saved runs on a schedule. They fire while the worker runs."
      }
      actions={
        <Button render={<Link to="/watches/new" />}>
          <PlusIcon />
          New watch
        </Button>
      }
    >
      <WatchTable watches={watches} />
    </Page>
  );
}
