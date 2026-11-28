import { systemTheme, Theme } from "@piggy/core";
import { PortalHost, type ProgramSettings, portalOrigin } from "@piggy/creators";
import { creators, type Database, type PortalSide, type Project, portal } from "@piggy/db";

/**
 * **What a request is for, from its host:** the project whose program
 * names it, which of its two hosts it is, its program, its theme, and the
 * origin links are made from. A host no program names is no site.
 */
export interface Site {
  project: Project;
  program: ProgramSettings;
  side: PortalSide;
  host: string;
  origin: string;
  theme: Theme;
}

/** The host a request was made to, as a browser sends it, lower-cased; Caddy passes it through. */
export const hostOf = (request: Request): string | null => {
  const host = PortalHost.safeParse(request.headers.get("host") ?? new URL(request.url).host);
  return host.success ? host.data : null;
};

export const siteAt = async (db: Database, host: string): Promise<Site | undefined> => {
  const found = await portal.projectAt(db, host);
  if (!found) return undefined;
  const { project, side } = found;
  const program = await creators.program(db, project.id, project.context.countries);
  const theme = Theme.safeParse(project.theme);
  return {
    project,
    program,
    side,
    host,
    origin: portalOrigin(host),
    theme: theme.success ? theme.data : systemTheme,
  };
};
