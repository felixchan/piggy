import type { ProjectHue } from "@piggy/core";
import { cn } from "cn";

/** Each project hue's token, as a class Tailwind can see. */
const hueClass: Record<ProjectHue, string> = {
  amber: "bg-project-amber",
  rose: "bg-project-rose",
  violet: "bg-project-violet",
  sky: "bg-project-sky",
  teal: "bg-project-teal",
  lime: "bg-project-lime",
};

/** A project's small colour: a dot beside its name. */
export function ProjectDot({ hue, className }: { hue: ProjectHue; className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="project-dot"
      className={cn("inline-block size-2 shrink-0 rounded-full", hueClass[hue], className)}
    />
  );
}
