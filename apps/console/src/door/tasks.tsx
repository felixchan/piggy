import { type NewTask, taskKinds } from "@piggy/door";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Spinner } from "@piggy/ui/components/spinner";
import { Textarea } from "@piggy/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Choice, type Option } from "../components/choice.tsx";
import { api, issuesAt, issuesOf, read, reasonOf, type TaskInfo } from "../lib/api.ts";
import { taskBadges } from "../lib/door.ts";
import { ago, day } from "../lib/format.ts";
import { queries } from "../lib/queries.ts";

const NONE = "none";

/** The end of a day where the owner is, as the time a task is due by. */
const endOf = (date: string) => new Date(`${date}T23:59:59`).toISOString();

/**
 * Write an ask: a task by hand, its title and body, and optionally its
 * project, the one agent it is for, and when it is due.
 */
export function NewTaskForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const projects = useQuery(queries.projects()).data ?? [];
  const agents = (useQuery(queries.agents()).data ?? []).filter((a) => a.revokedAt === null);
  const [project, setProject] = useState(NONE);
  const [assignee, setAssignee] = useState(NONE);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [due, setDue] = useState("");
  const write = useMutation({
    mutationFn: (json: NewTask) => read(api.tasks.$post({ json })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tasks"] });
      onDone();
    },
  });
  const at = (field: string) => issuesAt(issuesOf(write.error), field);
  const projectOptions: Option<string>[] = [
    { value: NONE, label: "No project" },
    ...projects.map((p) => ({ value: p.slug, label: p.name, hue: p.hue })),
  ];
  const agentOptions: Option<string>[] = [
    { value: NONE, label: "Any agent" },
    ...agents.map((a) => ({ value: a.name, label: a.title })),
  ];

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        write.mutate({
          title,
          body,
          project: project === NONE ? null : project,
          assignee: assignee === NONE ? null : assignee,
          dueAt: due === "" ? null : endOf(due),
        });
      }}
    >
      <FieldGroup>
        <Field data-invalid={at("title").length > 0}>
          <FieldLabel htmlFor="task-title">Title</FieldLabel>
          <Input
            id="task-title"
            value={title}
            placeholder="Find twenty sunscreen creators in Australia"
            aria-invalid={at("title").length > 0}
            onChange={(event) => setTitle(event.target.value)}
          />
          <FieldError errors={at("title")} />
        </Field>
        <Field data-invalid={at("body").length > 0}>
          <FieldLabel htmlFor="task-body">What to do</FieldLabel>
          <Textarea
            id="task-body"
            value={body}
            rows={4}
            onChange={(event) => setBody(event.target.value)}
          />
          <FieldError errors={at("body")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field data-invalid={at("project").length > 0}>
            <FieldLabel htmlFor="task-project">Project</FieldLabel>
            <Choice
              id="task-project"
              label="Project"
              value={project}
              options={projectOptions}
              onChange={setProject}
            />
            <FieldError errors={at("project")} />
          </Field>
          <Field data-invalid={at("assignee").length > 0}>
            <FieldLabel htmlFor="task-assignee">For</FieldLabel>
            <Choice
              id="task-assignee"
              label="For"
              value={assignee}
              options={agentOptions}
              onChange={setAssignee}
            />
            <FieldError errors={at("assignee")} />
          </Field>
          <Field data-invalid={at("dueAt").length > 0}>
            <FieldLabel htmlFor="task-due">Due</FieldLabel>
            <Input
              id="task-due"
              type="date"
              value={due}
              onChange={(event) => setDue(event.target.value)}
            />
            <FieldError errors={at("dueAt")} />
          </Field>
        </div>
        <Field orientation="horizontal">
          <Button type="submit" disabled={write.isPending || title.trim() === ""}>
            {write.isPending && <Spinner />}
            Write the task
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}

/** Who holds a task, or whom it is for. */
const holder = (task: TaskInfo): string =>
  task.claimant
    ? `Taken by ${task.claimant.title} ${ago(task.claimedAt ?? task.createdAt)}`
    : `For ${task.assigned?.title ?? "any agent"}`;

/**
 * One task: its title, kind, project, who has it, when it is due, its body,
 * why the last agent gave it back, its result, and Drop.
 */
export function TaskItem({ task }: { task: TaskInfo }) {
  const queryClient = useQueryClient();
  const badge = taskBadges[task.status];
  const drop = useMutation({
    mutationFn: () => read(api.tasks[":id"].drop.$post({ param: { id: task.id } })),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["tasks"] }),
  });
  const droppable = task.status === "open" || task.status === "claimed";
  return (
    <li aria-label={task.title} className="flex flex-col gap-2 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <span className="font-medium">{task.title}</span>
        <span className="text-muted-foreground">{taskKinds[task.kind].title}</span>
        {droppable && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            disabled={drop.isPending}
            onClick={() => {
              if (window.confirm(`Drop "${task.title}"?`)) drop.mutate();
            }}
          >
            Drop
          </Button>
        )}
      </div>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
        {task.project ? (
          <span className="flex items-center gap-1.5">
            <ProjectDot hue={task.project.hue} />
            {task.project.name}
          </span>
        ) : (
          <span>No project</span>
        )}
        <span aria-hidden>·</span>
        <span>{holder(task)}</span>
        {task.dueAt && (
          <>
            <span aria-hidden>·</span>
            <span>Due {day(task.dueAt)}</span>
          </>
        )}
      </span>
      {task.body && <p className="whitespace-pre-line">{task.body}</p>}
      {task.releasedReason && task.status !== "done" && (
        <p className="whitespace-pre-line text-muted-foreground">
          <span className="font-medium">Given back: </span>
          {task.releasedReason}
        </p>
      )}
      {task.result && (
        <p className="whitespace-pre-line rounded-md bg-muted p-2">
          <span className="font-medium">Result: </span>
          {task.result}
        </p>
      )}
      {drop.error && <p className="text-destructive">{reasonOf(drop.error)}</p>}
    </li>
  );
}
