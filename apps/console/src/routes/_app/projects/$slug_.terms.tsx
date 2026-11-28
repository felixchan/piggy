import { Storefront, type StorefrontCode } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { RefreshCwIcon } from "lucide-react";
import { z } from "zod";
import { BoardTable } from "../../../board/board-table.tsx";
import { CandidateTable } from "../../../board/candidate-table.tsx";
import { Choice, type Option } from "../../../components/choice.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { api, type Board, read } from "../../../lib/api.ts";
import { counted, country } from "../../../lib/format.ts";
import { queries } from "../../../lib/queries.ts";

const ALL = "all";

/** The country filter lives in the URL; without one it is the project's first country. */
const TermsSearch = z.object({
  country: z
    .union([Storefront, z.literal(ALL)])
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute("/_app/projects/$slug_/terms")({
  validateSearch: TermsSearch,
  component: Terms,
});

/** "12 runs, about a minute": what a refresh will make, said before it is pressed. */
const refreshLine = ({ runs, minutes }: Board["refresh"]) =>
  runs === 0
    ? "Every cell has a run from the last day."
    : `${counted(runs, "run", "runs")}, about ${minutes === 1 ? "a minute" : `${minutes} minutes`}`;

function Terms() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const queryClient = useQueryClient();
  const { data: project } = useQuery(queries.project(slug));
  const { data: board } = useQuery(queries.board(slug));

  const refresh = useMutation({
    mutationFn: () => read(api.projects[":slug"].board.refresh.$post({ param: { slug } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queries.board(slug).queryKey }),
  });
  const addTerm = useMutation({
    mutationFn: (term: string) => {
      if (!project) throw new Error("the project has not loaded");
      const context = { ...project.context, terms: [...project.context.terms, term] };
      return read(api.projects[":slug"].$patch({ param: { slug }, json: { context } }));
    },
    // A project's terms feed the board and the tools' prefill, so both are read again.
    onSuccess: () =>
      Promise.all(
        ["projects", "tools"].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      ),
  });

  if (!project || !board) return <Page title="Terms">{<Skeleton className="h-40" />}</Page>;

  const chosen: StorefrontCode | typeof ALL = search.country ?? project.context.countries[0] ?? ALL;
  const countryOptions: Option<string>[] = [
    { value: ALL, label: "All countries" },
    ...project.context.countries.map((code) => ({ value: code, label: country(code) })),
  ];
  const rows = board.rows.filter((row) => chosen === ALL || row.country === chosen);

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <ProjectDot hue={project.hue} className="size-3" />
          {project.name} · Terms
        </span>
      }
      description="Each term's demand in each country, from the tools' latest runs. Every cell links to its run."
      actions={
        <>
          <span className="text-sm text-muted-foreground">
            {refresh.isSuccess
              ? `Queued ${counted(refresh.data.queued, "run", "runs")}.`
              : refreshLine(board.refresh)}
          </span>
          <Button
            variant="outline"
            disabled={board.refresh.runs === 0 || refresh.isPending}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending ? <Spinner /> : <RefreshCwIcon />}
            Refresh
          </Button>
        </>
      }
    >
      <Section
        title={
          board.asking > 0 ? (
            <span className="flex items-center gap-2">
              Terms <Spinner /> {counted(board.asking, "run", "runs")} still being asked
            </span>
          ) : (
            "Terms"
          )
        }
        actions={
          <Choice
            label="Country"
            value={chosen}
            options={countryOptions}
            onChange={(value) =>
              navigate({
                search: (prev) => ({ ...prev, country: TermsSearch.shape.country.parse(value) }),
                replace: true,
              })
            }
          />
        }
      >
        <BoardTable
          rows={rows}
          empty="No terms yet: add them to the project's context, or from the suggestions below."
        />
      </Section>
      <Section title="Suggested terms">
        <CandidateTable
          candidates={board.candidates}
          adding={addTerm.isPending ? addTerm.variables : undefined}
          onAdd={(term) => addTerm.mutate(term)}
        />
      </Section>
    </Page>
  );
}
