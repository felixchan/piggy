import { type TaskStatus, taskStatuses } from "@piggy/door";
import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { Page, Section } from "../../components/page.tsx";
import { NewTaskForm, TaskItem } from "../../door/tasks.tsx";
import { taskBadges } from "../../lib/door.ts";
import { queries } from "../../lib/queries.ts";

export const Route = createFileRoute("/_app/tasks")({ component: Tasks });

/**
 * The tasks the owner leaves the agents, by status: open, taken, done (with
 * each result), dropped. An agent takes one through the door; a claim not
 * finished in a day opens again.
 */
function Tasks() {
  const { data: tasks = [] } = useQuery(queries.tasks());
  const [writing, setWriting] = useState(false);
  const byStatus = (status: TaskStatus) => tasks.filter((task) => task.status === status);
  return (
    <Page
      title="Tasks"
      description="Work you leave for the agents. Each takes the oldest it may, does it, and gives its result or gives it back."
      actions={
        <Button onClick={() => setWriting(true)} disabled={writing}>
          <PlusIcon />
          Write a task
        </Button>
      }
    >
      {writing && (
        <Section title="Write a task">
          <Card className="max-w-3xl">
            <CardContent>
              <NewTaskForm onDone={() => setWriting(false)} />
            </CardContent>
          </Card>
        </Section>
      )}
      {tasks.length === 0 && <p className="text-sm text-muted-foreground">None yet.</p>}
      {taskStatuses.map((status) => {
        const these = byStatus(status);
        return (
          these.length > 0 && (
            <Section key={status} title={taskBadges[status].label}>
              <ul aria-label={taskBadges[status].label} className="divide-y rounded-lg border">
                {these.map((task) => (
                  <TaskItem key={task.id} task={task} />
                ))}
              </ul>
            </Section>
          )
        );
      })}
    </Page>
  );
}
