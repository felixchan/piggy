import { currencyOf } from "@piggy/core";
import { agents, type Database, owner, projects } from "@piggy/db";

/** Who the owner is, in words, before the owner's user row is made. */
const UNNAMED_OWNER = "the owner";

/**
 * The projects and agents a list of rows points at by id, as the console
 * shows them: a project by its slug, name, hue and currency, an agent by its name and
 * title; and the owner by the name on their user row. Read once for the
 * whole list.
 */
export const namesOf = async (db: Database) => {
  const [allProjects, allAgents, ownerName] = await Promise.all([
    projects.list(db),
    agents.list(db),
    owner.name(db),
  ]);
  const projectById = new Map(
    allProjects.map(({ id, slug, name, hue, context }) => [
      id,
      { slug, name, hue, currency: currencyOf(context) },
    ]),
  );
  const agentById = new Map(allAgents.map(({ id, name, title }) => [id, { name, title }]));
  return {
    project: (id: string | null) => (id === null ? null : (projectById.get(id) ?? null)),
    agent: (id: string | null) => (id === null ? null : (agentById.get(id) ?? null)),
    owner: ownerName ?? UNNAMED_OWNER,
  };
};
