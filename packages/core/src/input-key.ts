import { canonicalJson } from "./canonical-json.ts";
import { sha256 } from "./sha256.ts";

/**
 * The identity of a run's question: sha256 of `id@version:canonicalJson(input)`.
 * Two runs with the same key asked the same thing, so their outputs compare.
 */
export const inputKey = (tool: { id: string; version: number }, input: unknown): Promise<string> =>
  sha256(`${tool.id}@${tool.version}:${canonicalJson(input)}`);
