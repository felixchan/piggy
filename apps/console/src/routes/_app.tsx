import { SidebarInset, SidebarProvider, SidebarTrigger } from "@piggy/ui/components/sidebar";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppSidebar } from "../components/app-sidebar.tsx";
import { useChosenProject } from "../lib/chosen-project.ts";
import { queries } from "../lib/queries.ts";

/**
 * The signed-in shell: the sidebar, and the page beside it. Where the box
 * requires two-factor and the owner hasn't turned it on, only Settings, and
 * nothing beside it.
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(queries.session());
    if (!session) throw redirect({ to: "/sign-in", search: { redirect: location.href } });
    if (session.twoFactorFirst && location.pathname !== "/settings") {
      throw redirect({ to: "/settings" });
    }
    return session;
  },
  loader: ({ context }) =>
    context.twoFactorFirst ? null : context.queryClient.ensureQueryData(queries.projects()),
  component: Shell,
});

function Shell() {
  const { twoFactorFirst } = Route.useRouteContext();
  return twoFactorFirst ? <TwoFactorFirst /> : <Console />;
}

/** Only Settings, until two-factor is on. */
function TwoFactorFirst() {
  return (
    <main className="min-h-svh bg-background">
      <header className="flex h-12 items-center gap-2 border-b px-4 text-sm">
        <span className="font-semibold">Piggy</span>
        <span className="text-muted-foreground">Turn on two-factor first</span>
      </header>
      <Outlet />
    </main>
  );
}

function Console() {
  const { project } = useChosenProject();
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-3">
          <SidebarTrigger />
          <span className="truncate text-sm text-muted-foreground">
            {project ? project.name : "No project"}
          </span>
        </header>
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  );
}
