import type { Frame } from "./pages/layout.tsx";
import type { PortalServices } from "./services.ts";
import type { Site } from "./site.ts";

/** Who provides the offer, from the project's terms file; the app's name until it says. */
export const providerOf = (services: Pick<PortalServices, "files">, site: Site): string =>
  services.files.terms(site.project.slug)?.fields.provider ?? site.project.name;

/** A site's frame: the app's name, its theme and mark, and the footer's line. */
export const frameOf = (services: Pick<PortalServices, "files">, site: Site): Frame => ({
  app: site.project.name,
  theme: site.theme,
  mark: services.files.mark(site.project.slug),
  home: site.side === "creators" ? "/" : null,
  provider: `${site.project.name} · offered by ${providerOf(services, site)}`,
});
