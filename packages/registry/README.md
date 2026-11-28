# @piggy/registry

The one list of tools. The api, the worker and the schedules read nothing
else.

## Adding a tool

1. A package, `packages/tools/<id>`: its input and output schemas, its
   `run` through `ctx.fetch`, its `prefill` from a project's context, and a
   recording of a real reply for its tests and for `PIGGY_FETCH=fixtures`.
2. One line in `src/index.ts`.
3. One view module, `apps/console/src/tools/<id>/`, exporting `InputForm`,
   `WatchInputsForm`, `ResultView` and `RunSummary`, and its line in
   `apps/console/src/tools/index.ts`. The console's test fails until it
   exists.

If the tool calls a new host, give it a rate in
`apps/worker/src/fetch/rates.ts`.
