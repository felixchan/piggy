import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** `portal/` at the repository's root: each project's terms, agreements, rules, mark, theme and fonts. */
export const repositoryFiles = fileURLToPath(new URL("../../../portal", import.meta.url));

/**
 * **A portal file's status, each a row:** a `draft` until the owner's lawyer
 * has read it, then `reviewed`. Each file begins with its status.
 */
export const fileStatuses = {
  draft: { title: "Draft" },
  reviewed: { title: "Reviewed" },
} as const;
export type FileStatus = keyof typeof fileStatuses;

/** A text file of the portal's: its header's fields (its status first), and its body in markdown. */
export interface PortalDoc {
  status: FileStatus;
  fields: Readonly<Record<string, string>>;
  body: string;
}

/**
 * A file's header and body: `key: value` lines at its top, then a blank
 * line. A file with no known status is refused, so nothing is shown or
 * signed whose status no one wrote.
 */
export const docOf = (text: string, name: string): PortalDoc => {
  const [head = "", ...rest] = text.replace(/\r\n/g, "\n").split(/\n\s*\n/);
  const fields = Object.fromEntries(
    head
      .split("\n")
      .map((line) => /^([a-z]+):\s*(.+)$/.exec(line.trim()))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => [match[1] ?? "", (match[2] ?? "").trim()]),
  );
  const status = fields.status;
  if (status !== "draft" && status !== "reviewed") {
    throw new Error(`${name} begins with no status: "status: draft" or "status: reviewed"`);
  }
  return { status, fields, body: rest.join("\n\n").trim() };
};

const SAFE = /^[a-z0-9][a-z0-9.-]*$/;

/**
 * **The portal's files,** read from `portal/<slug>/` (the repository's, or
 * the box's copy beside its bundle) and kept once read: a change is a
 * commit and a restart, never an edit in the console.
 */
export const portalFiles = (root: string = repositoryFiles) => {
  const kept = new Map<string, Buffer | null>();
  const read = (...parts: string[]): Buffer | null => {
    if (!parts.every((part) => SAFE.test(part))) return null;
    const path = join(root, ...parts);
    if (!kept.has(path)) {
      try {
        kept.set(path, readFileSync(path));
      } catch {
        kept.set(path, null);
      }
    }
    return kept.get(path) ?? null;
  };
  const doc = (...parts: string[]) => {
    const bytes = read(...parts);
    return bytes === null ? undefined : docOf(bytes.toString("utf8"), parts.join("/"));
  };
  return {
    /** The offer's full terms (`terms.md`). */
    terms: (slug: string) => doc(slug, "terms.md"),
    /** An agreement's text by its version (`agreements/<version>.md`). */
    agreement: (slug: string, version: string) => doc(slug, "agreements", `${version}.md`),
    /** The rules a creator works under, written to them (`rules.md`). */
    rules: (slug: string) => doc(slug, "rules.md"),
    /** The app's mark (`mark.svg`), drawn in the text's colour. */
    mark: (slug: string) => read(slug, "mark.svg")?.toString("utf8"),
    /** One of the theme's font files (`fonts/<file>`). */
    font: (slug: string, file: string) => read(slug, "fonts", file),
  };
};
export type PortalFiles = ReturnType<typeof portalFiles>;
