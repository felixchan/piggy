import { createHash, randomBytes } from "node:crypto";
import { actions, agents, connect, projects, proposals, tasks } from "@piggy/db";
import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { testDatabaseOf } from "@piggy/db/testing";

/**
 * Before the door's pictures, on a look database already migrated, seeded
 * and given the test owner:
 * - two agents, Assistant (read, research, propose; every project) and Grok
 *   (read, tasks; Tidewise only), each with a key no one holds;
 * - two change proposals from Assistant waiting on Tidewise, and one that failed when
 *   it was approved;
 * - three tasks: one open for any agent, one Grok has taken, and one done
 *   with its result;
 * - Assistant's log as the door writes it: its proposals, a refusal, and a day's
 *   reads counted.
 *
 * A test database only. Run again, it makes nothing twice.
 *
 * `DATABASE_URL=<…/piggy_test_<namespace>_look> pnpm exec tsx e2e/pictures-door.ts`
 */
loadLocalEnv();
const url = requireEnv("DATABASE_URL");
testDatabaseOf(url, "set up the door's pictures in");

/** A key no one will ever hold: the pictures need only its prefix. */
const unheldKey = () => {
  const key = `pig_${randomBytes(32).toString("base64url")}`;
  return { keyHash: createHash("sha256").update(key).digest("hex"), keyPrefix: key.slice(0, 8) };
};

const { db, close } = connect(url);
try {
  const tidewise = await projects.bySlug(db, "tidewise");
  if (!tidewise) throw new Error("seed the look database first: no Tidewise");
  const assistant =
    (await agents.byName(db, "assistant")) ??
    (await agents.create(db, {
      name: "assistant",
      title: "Assistant",
      scopes: ["read", "research", "propose"],
      caps: {},
      projects: [],
      ...unheldKey(),
    }));
  const grok =
    (await agents.byName(db, "grok")) ??
    (await agents.create(db, {
      name: "grok",
      title: "Grok",
      scopes: ["read", "tasks"],
      caps: { "runs.start": 10 },
      projects: ["tidewise"],
      ...unheldKey(),
    }));

  if ((await proposals.list(db, { proposedBy: assistant.id })).length === 0) {
    const inTwoWeeks = new Date(Date.now() + 14 * 86_400_000);
    const changes = [
      { day: "2026-10-29", kind: "post", title: "Maya's first video: the UV index at noon" },
      { day: "2026-10-30", kind: "campaign", title: "Sydney beach posters, week one" },
      { day: "2026-10-28", kind: "post", title: "A post with no project" },
    ] as const;
    const made = [];
    for (const [index, change] of changes.entries()) {
      made.push(
        await proposals.create(db, {
          projectId: index < 2 ? tidewise.id : null,
          kind: "change",
          payload: { ...change, note: index === 0 ? "Posted at 9 am; 1,200 views so far." : "" },
          summary: `${change.day} · ${change.kind}: ${change.title}`,
          proposedBy: assistant.id,
          expiresAt: inTwoWeeks,
        }),
      );
    }
    const orphan = made[2];
    if (orphan) {
      await proposals.fail(db, orphan.id, "", "Error: a change belongs to a project");
    }
    const day = new Date().toISOString().slice(0, 10);
    for (const tool of ["projects.list", "numbers.read", "numbers.read", "changes.list"]) {
      await actions.countRead(db, { agentId: assistant.id, tool, day });
    }
    await actions.record(db, {
      actor: "agent",
      agentId: assistant.id,
      tool: "tasks.next",
      projectId: null,
      input: {},
      outcome: "refused",
      reason: 'this key lacks the scope "tasks"',
    });
    for (const [index, proposal] of made.entries()) {
      await actions.record(db, {
        actor: "agent",
        agentId: assistant.id,
        tool: "changes.propose",
        projectId: proposal.projectId,
        input: proposal.payload,
        outcome: "ok",
        ref: proposal.id,
        idempotencyKey: `pictures-${index}`,
      });
    }
  }

  if ((await tasks.list(db)).length === 0) {
    const ask = (title: string, body: string, assignee: string | null) =>
      tasks.create(db, {
        projectId: tidewise.id,
        kind: "ask",
        title,
        body,
        payload: {},
        assignee,
        dueAt: new Date(Date.now() + 7 * 86_400_000),
        createdBy: "owner",
      });
    const found = await ask(
      "Find twenty sunscreen creators in Australia",
      "TikTok or Instagram, 5k to 100k followers, posting about the sun or skin.",
      grok.id,
    );
    await tasks.next(db, grok.id, [tidewise.id]);
    await tasks.done(db, grok.id, found.id, "Twenty found; the list is in the Creators sheet.");
    await ask("Check what UVLens changed in its listing this month", "", null);
    await tasks.next(db, grok.id, [tidewise.id]);
    await ask("Read the reviews of the top five UV apps for what people miss", "", null);
  }
  console.log("the door's pictures: Assistant, Grok, three proposals and three tasks");
} finally {
  await close();
}
