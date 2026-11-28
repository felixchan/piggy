# @piggy/door

**The door's registries** (`door.ts`), how agents work Piggy. What an
agent may do is data here, enforced by Piggy and never asked of the
agent. It is pure, and depends on `@piggy/core` alone.

- `scopes`: each scope a row, its title and what it allows (`read`,
  `research`, `propose`, `tasks`, `creators`, `outreach`).
- `caps`: each cap a row, its title and its default a day (`runs.start`
  50, `proposals.make` 20); `capLimit` is an agent's own limit or the
  default; a cap's day runs from midnight UTC (`capDayStart`,
  `capResetsAt`).
- `NewAgent` (name, title, scopes, caps, projects: none means every
  project), `IdempotencyKey` (1–100 characters), the action log's actors
  and outcomes, the proposal statuses (`waiting` · `approved` ·
  `declined` · `expired` · `failed`) with `PROPOSAL_DAYS` (14) and
  `Decision` (the owner's note), and the task statuses (`open` ·
  `claimed` · `done` · `dropped`) with `TASK_CLAIM_HOURS` (24).
- `taskKinds`: each kind of task a row; `ask` is a task the owner writes
  by hand (`NewTask`).
- The `outreach` scope, the `outreach.send` cap (30 a day, the program's
  own day cap), the `answer` and `follow_up` task kinds, and the
  `follow_up` and `answer` rules (`taskRules`' `by`: the hourly schedule,
  or a reply read from the mailbox).
