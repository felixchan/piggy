import { DAILY_AT_SEVEN } from "@piggy/core";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { Checkbox } from "@piggy/ui/components/checkbox";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Choice, type Option } from "../../../components/choice.tsx";
import { Page } from "../../../components/page.tsx";
import { api, issuesAt, issuesOf, read } from "../../../lib/api.ts";
import { useChosenProject } from "../../../lib/chosen-project.ts";
import { queries } from "../../../lib/queries.ts";
import { viewOf } from "../../../tools/index.ts";

export const Route = createFileRoute("/_app/watches/new")({ component: NewWatch });

const NONE = "none";

function NewWatch() {
  const { slug, project } = useChosenProject();
  const { data: tools = [] } = useQuery(queries.tools(slug));
  const { data: projects = [] } = useQuery(queries.projects());
  const navigate = useNavigate();
  const [toolId, setToolId] = useState(tools[0]?.id ?? "appstore-search");
  const [name, setName] = useState("");
  const [inputs, setInputs] = useState<unknown[]>([]);
  const [cron, setCron] = useState(DAILY_AT_SEVEN);
  const [timezone, setTimezone] = useState(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [projectId, setProjectId] = useState(project?.id ?? NONE);
  const [enabled, setEnabled] = useState(true);
  const tool = tools.find((t) => t.id === toolId);
  const view = viewOf(toolId);

  const create = useMutation({
    mutationFn: () =>
      read(
        api.watches.$post({
          json: {
            name,
            toolId,
            inputs,
            cron,
            timezone,
            enabled,
            projectId: projectId === NONE ? null : projectId,
          },
        }),
      ),
    onSuccess: ({ watch }) => navigate({ to: "/watches/$watchId", params: { watchId: watch.id } }),
  });
  const issues = issuesOf(create.error);
  const at = (field: string) => issuesAt(issues, field);

  const projectOptions: Option<string>[] = [
    { value: NONE, label: "No project" },
    ...projects.map((p) => ({ value: p.id, label: p.name, hue: p.hue })),
  ];

  return (
    <Page title="New watch" description="A saved run on a schedule.">
      <Card className="max-w-2xl">
        <CardContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <FieldGroup>
              <Field data-invalid={at("name").length > 0}>
                <FieldLabel htmlFor="watch-name">Name</FieldLabel>
                <Input
                  id="watch-name"
                  value={name}
                  placeholder="Morning store search"
                  aria-invalid={at("name").length > 0}
                  onChange={(event) => setName(event.target.value)}
                />
                <FieldError errors={at("name")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="watch-tool">Tool</FieldLabel>
                <Choice
                  id="watch-tool"
                  label="Tool"
                  className="w-full"
                  value={toolId}
                  options={tools.map((t) => ({ value: t.id, label: t.title }))}
                  onChange={setToolId}
                />
              </Field>
              {tool && view && (
                <div key={`${toolId}-${slug ?? "none"}`}>
                  {view.watchInputsForm({ prefill: tool.prefill, issues, onChange: setInputs })}
                </div>
              )}
              <FieldSeparator />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field data-invalid={at("cron").length > 0}>
                  <FieldLabel htmlFor="watch-cron">Schedule (cron)</FieldLabel>
                  <div className="flex gap-2">
                    <Input
                      id="watch-cron"
                      className="font-mono"
                      value={cron}
                      aria-invalid={at("cron").length > 0}
                      onChange={(event) => setCron(event.target.value)}
                    />
                    <Button type="button" variant="outline" onClick={() => setCron(DAILY_AT_SEVEN)}>
                      Daily at 07:00
                    </Button>
                  </div>
                  <FieldError errors={at("cron")} />
                </Field>
                <Field data-invalid={at("timezone").length > 0}>
                  <FieldLabel htmlFor="watch-timezone">Time zone</FieldLabel>
                  <Input
                    id="watch-timezone"
                    value={timezone}
                    aria-invalid={at("timezone").length > 0}
                    onChange={(event) => setTimezone(event.target.value)}
                  />
                  <FieldError errors={at("timezone")} />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="watch-project">Project</FieldLabel>
                <Choice
                  id="watch-project"
                  label="Project"
                  className="w-full sm:w-64"
                  value={projectId}
                  options={projectOptions}
                  onChange={setProjectId}
                />
                <FieldDescription>Its runs are filed there.</FieldDescription>
              </Field>
              <Field orientation="horizontal">
                <Checkbox
                  id="watch-enabled"
                  checked={enabled}
                  onCheckedChange={(on) => setEnabled(on)}
                />
                <FieldLabel htmlFor="watch-enabled" className="font-normal">
                  On: fire on schedule
                </FieldLabel>
              </Field>
              <Field orientation="horizontal">
                <Button type="submit" disabled={create.isPending || inputs.length === 0}>
                  {create.isPending && <Spinner />}
                  Save the watch
                </Button>
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </Page>
  );
}
