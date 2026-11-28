import { agents, projects, tasks } from "@piggy/db";
import { NewTask } from "@piggy/door";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv, Services } from "../services.ts";
import { invalid, valid } from "../validate.ts";
import { ownerDid } from "../work/log.ts";
import { namesOf } from "../work/names.ts";

const IdParam = z.object({ id: z.uuid() });

/**
 * The tasks, under `/api/tasks`: the owner writes an `ask` by hand, and drops
 * one they no longer want. Agents take, finish and give back tasks through
 * the door.
 */
export const taskRoutes = ({ db }: Services) =>
  new Hono<AppEnv>()
    .get("/", async (c) => {
      const [all, names] = await Promise.all([tasks.list(db), namesOf(db)]);
      return c.json({
        tasks: all.map((task) => ({
          ...task,
          project: names.project(task.projectId),
          assigned: names.agent(task.assignee),
          claimant: names.agent(task.claimedBy),
        })),
      });
    })
    .post("/", valid("json", NewTask), async (c) => {
      const written = c.req.valid("json");
      const [project, assignee] = await Promise.all([
        written.project === null ? null : projects.bySlug(db, written.project),
        written.assignee === null ? null : agents.byName(db, written.assignee),
      ]);
      const issues = [
        ...(project === undefined ? [{ field: "project", message: "no such project" }] : []),
        ...(assignee === undefined || assignee?.revokedAt
          ? [{ field: "assignee", message: "no such agent" }]
          : []),
      ];
      if (issues.length > 0) return invalid(c, issues);
      const task = await tasks.create(db, {
        projectId: project?.id ?? null,
        kind: "ask",
        title: written.title,
        body: written.body,
        payload: {},
        assignee: assignee?.id ?? null,
        dueAt: written.dueAt === null ? null : new Date(written.dueAt),
        createdBy: "owner",
      });
      await ownerDid(db, {
        tool: "tasks.write",
        projectId: task.projectId,
        input: written,
        outcome: "ok",
        ref: task.id,
      });
      return c.json({ task }, 201);
    })
    .post("/:id/drop", valid("param", IdParam), async (c) => {
      const task = await tasks.drop(db, c.req.valid("param").id);
      if (!task) {
        return c.json(
          { error: "refused" as const, reason: "Only an open or claimed task can be dropped." },
          409,
        );
      }
      await ownerDid(db, {
        tool: "tasks.drop",
        projectId: task.projectId,
        input: { id: task.id },
        outcome: "ok",
        ref: task.id,
      });
      return c.json({ task });
    });
