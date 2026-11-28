import { tasks } from "@piggy/db";
import { z } from "zod";
import { TaskOut } from "../outputs.ts";
import { defineDoorTool, Refused, writes } from "../tool.ts";

const notHeld = "not a task this agent holds";

export const tasksNext = defineDoorTool({
  name: "tasks.next",
  title: "Take the next task",
  description:
    "Claims the oldest open task this agent may take, assigned to it or to any agent, within its projects, and answers with it, or with null when there is none. A claim not finished in 24 hours opens again.",
  scope: "tasks",
  input: z.object({}),
  output: z.object({ task: TaskOut.nullable() }),
  annotations: writes,
  run: async ({ db }, call) => {
    const task = await tasks.next(db, call.agent.id, await call.reach());
    if (task) call.made(task.id);
    return { task: task ?? null };
  },
});

export const tasksDone = defineDoorTool({
  name: "tasks.done",
  title: "Finish a task",
  description: "Finishes a task this agent holds, with its result.",
  scope: "tasks",
  input: z.object({
    id: z.uuid(),
    result: z.string().trim().min(1).max(20_000).describe("What was found or done."),
  }),
  output: z.object({ task: TaskOut }),
  annotations: writes,
  run: async ({ db }, call, { id, result }) => {
    const task = await tasks.done(db, call.agent.id, id, result);
    if (!task) throw new Refused(notHeld);
    call.made(task.id);
    return { task };
  },
});

export const tasksRelease = defineDoorTool({
  name: "tasks.release",
  title: "Give a task back",
  description: "Gives back a task this agent holds, with why, so it opens again.",
  scope: "tasks",
  input: z.object({
    id: z.uuid(),
    reason: z.string().trim().min(1).max(500).describe("Why it is given back."),
  }),
  output: z.object({ task: TaskOut }),
  annotations: writes,
  run: async ({ db }, call, { id, reason }) => {
    const task = await tasks.release(db, call.agent.id, id, reason);
    if (!task) throw new Refused(notHeld);
    call.made(task.id);
    return { task };
  },
});
