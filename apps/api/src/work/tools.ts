import type { AnyTool, ProjectContext } from "@piggy/core";

/**
 * A tool as Piggy shows it: its id, version, title and line, and what a
 * chosen project fills in (the tool decides what it reads). The Tools page
 * and the door's `tools.list` both read it.
 */
export const describeTool = (tool: AnyTool, context: ProjectContext | undefined) => ({
  id: tool.id,
  version: tool.version,
  title: tool.title,
  summary: tool.summary,
  /** What a chosen project fills in; the tool decides what it reads. */
  prefill: (context && tool.prefill?.(context)) ?? {},
});
