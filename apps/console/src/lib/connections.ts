import {
  type ConnectionStatus,
  type FormField,
  type ProjectContext,
  type ProjectText,
  projectTextTitles,
  type SaveConnection,
} from "@piggy/core";
import type { ConnectionInfo } from "./api.ts";
import { ago } from "./format.ts";

/** What a connection's card says it is: not connected until a secret is saved, then its status. */
export type ConnectionState = "not-connected" | ConnectionStatus;

export const stateOf = (
  c: Pick<ConnectionInfo, "saved" | "hasSecret" | "status">,
): ConnectionState => (c.saved && c.hasSecret ? c.status : "not-connected");

/** "Checked 3 minutes ago", or that it never was. */
export const lastCheck = (c: Pick<ConnectionInfo, "lastCheckedAt">): string =>
  c.lastCheckedAt ? `Checked ${ago(c.lastCheckedAt)}` : "Not checked yet";

/**
 * The form's text for each field, from what was saved. A field the project
 * holds too starts from the project's value while its own is empty.
 */
export const draftOf = (
  fields: readonly FormField[],
  saved: Record<string, unknown>,
  context?: Pick<ProjectContext, ProjectText>,
): Record<string, string> =>
  Object.fromEntries(
    fields.map((f) => [
      f.name,
      String(saved[f.name] ?? (f.fromProject && context?.[f.fromProject]) ?? ""),
    ]),
  );

/**
 * One line for each saved setting the project holds too, where the two
 * differ: "The project's App Store id is 6450000000, and this connection's
 * App id is not set."
 */
export const differences = (
  c: {
    saved: boolean;
    settings: Record<string, unknown>;
    form: { settings: readonly FormField[] };
  },
  context: Pick<ProjectContext, ProjectText>,
): string[] =>
  c.saved
    ? c.form.settings.flatMap((f) => {
        if (!f.fromProject) return [];
        const own = c.settings[f.name] === undefined ? undefined : String(c.settings[f.name]);
        const project = context[f.fromProject];
        if (own === project) return [];
        return [
          `The project's ${projectTextTitles[f.fromProject]} is ${project ?? "not set"}, and this connection's ${f.title} is ${own ?? "not set"}.`,
        ];
      })
    : [];

/** The fields as sent: an empty optional field is left out, an empty required one is sent to be named. */
const valuesOf = (fields: readonly FormField[], draft: Record<string, string>) =>
  Object.fromEntries(
    fields
      .map((f) => [f, draft[f.name]?.trim() ?? ""] as const)
      .filter(([f, value]) => value !== "" || !f.optional)
      .map(([f, value]) => [f.name, value]),
  );

/**
 * The body of a save. The secret goes only when something was typed into
 * it; otherwise the stored one stays.
 */
export const saveBody = (
  form: ConnectionInfo["form"],
  settings: Record<string, string>,
  secret: Record<string, string>,
): SaveConnection => {
  const typed = Object.values(secret).some((value) => value.trim() !== "");
  return {
    settings: valuesOf(form.settings, settings),
    ...(typed && { secret: valuesOf(form.secret, secret) }),
  };
};
