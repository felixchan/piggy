import { runIsActive } from "@piggy/core";
import { api, read } from "./api.ts";

const POLL = 500;

/** A run once it has ended: polled until it is no longer queued or running. */
export const settled = async (id: string) => {
  for (;;) {
    const { run } = await read(api.runs[":id"].$get({ param: { id } }));
    if (!runIsActive[run.status]) return run;
    await new Promise((resolve) => setTimeout(resolve, POLL));
  }
};
