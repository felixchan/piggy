import { Slug } from "@piggy/core";
import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, retainSearchParams } from "@tanstack/react-router";
import { z } from "zod";

/** The chosen project lives in the URL, and every link carries it. */
const RootSearch = z.object({ project: Slug.optional().catch(undefined) });

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: RootSearch,
  search: { middlewares: [retainSearchParams(["project"])] },
  component: Outlet,
});
