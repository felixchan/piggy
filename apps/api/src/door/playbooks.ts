import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * **A project's playbook:** the markdown files in `playbooks/<slug>/` of
 * the repository, served read-only through the door, as MCP resources and
 * as `playbook.read`. The list is the files in the folder, so steering the
 * agents is a commit.
 */

/** A file's name as the folder may hold it: no path, nothing hidden, markdown. */
const FILE = /^[a-z0-9][a-z0-9._-]*\.md$/i;

/** A resource's address: `playbook://<slug>/<file>`. */
export const playbookUri = (slug: string, file: string) => `playbook://${slug}/${file}`;

/** The project and file a resource's address names, or undefined. */
export const fromPlaybookUri = (uri: string): { slug: string; file: string } | undefined => {
  const match = /^playbook:\/\/([a-z0-9-]+)\/([^/]+)$/.exec(uri);
  return match?.[1] && match[2] && FILE.test(match[2])
    ? { slug: match[1], file: match[2] }
    : undefined;
};

export interface PlaybookFile {
  file: string;
  uri: string;
  /** Its first heading, or its name. */
  title: string;
}

const titleOf = (text: string, file: string) =>
  /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? file.replace(/\.md$/, "");

/** A project's playbook files, by name, with their titles; none when it has no folder. */
export const playbookFiles = async (folder: string, slug: string): Promise<PlaybookFile[]> => {
  const names = await readdir(path.join(folder, slug)).catch(() => [] as string[]);
  const files = names.filter((name) => FILE.test(name)).sort();
  return Promise.all(
    files.map(async (file) => ({
      file,
      uri: playbookUri(slug, file),
      title: titleOf(await readFile(path.join(folder, slug, file), "utf8"), file),
    })),
  );
};

/** One file's text, or undefined when the folder holds no such file. */
export const readPlaybook = async (
  folder: string,
  slug: string,
  file: string,
): Promise<string | undefined> =>
  FILE.test(file) && /^[a-z0-9-]+$/.test(slug)
    ? readFile(path.join(folder, slug, file), "utf8").catch(() => undefined)
    : undefined;
