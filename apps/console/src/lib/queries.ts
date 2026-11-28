import {
  type DayRange,
  importIsActive,
  type LatestRunQuery,
  type RunQuery,
  runIsActive,
} from "@piggy/core";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api, read, statusOf } from "./api.ts";

type SummaryQuery = Parameters<
  (typeof api.projects)[":slug"]["ledger"]["summary"]["$get"]
>[0]["query"];
type SeriesQuery = Parameters<
  (typeof api.projects)[":slug"]["ledger"]["series"]["$get"]
>[0]["query"];

type RunFilter = Partial<Omit<RunQuery, "cursor" | "limit">> & { limit?: number };

const asQuery = (filter: RunFilter) => ({
  ...filter,
  limit: filter.limit === undefined ? undefined : String(filter.limit),
});

/** Every read the console makes, keyed once. */
export const queries = {
  /** Who is signed in, and whether two-factor must be turned on first; null when no one is. */
  session: () =>
    queryOptions({
      queryKey: ["session"],
      queryFn: async () => {
        try {
          return await read(api.session.$get());
        } catch (error) {
          if (statusOf(error) === 401) return null;
          throw error;
        }
      },
      staleTime: 60_000,
    }),
  tools: (project: string | undefined) =>
    queryOptions({
      queryKey: ["tools", project ?? null],
      queryFn: async () => (await read(api.tools.$get({ query: { project } }))).tools,
    }),
  projects: () =>
    queryOptions({
      queryKey: ["projects"],
      queryFn: async () => (await read(api.projects.$get())).projects,
    }),
  project: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug],
      queryFn: async () => (await read(api.projects[":slug"].$get({ param: { slug } }))).project,
    }),
  board: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "board"],
      queryFn: () => read(api.projects[":slug"].board.$get({ param: { slug } })),
      // Poll while a refresh's runs are being asked.
      refetchInterval: (query) => (query.state.data?.asking ? 2_000 : false),
    }),
  summary: (slug: string, query: SummaryQuery) =>
    queryOptions({
      queryKey: ["projects", slug, "ledger", "summary", query],
      queryFn: () => read(api.projects[":slug"].ledger.summary.$get({ param: { slug }, query })),
    }),
  series: (slug: string, query: SeriesQuery) =>
    queryOptions({
      queryKey: ["projects", slug, "ledger", "series", query],
      queryFn: async () =>
        (await read(api.projects[":slug"].ledger.series.$get({ param: { slug }, query }))).series,
    }),
  listings: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "listings"],
      queryFn: async () =>
        (await read(api.projects[":slug"].listings.$get({ param: { slug } }))).listings,
    }),
  listing: (slug: string, locale: string) =>
    queryOptions({
      queryKey: ["projects", slug, "listings", locale],
      queryFn: () =>
        read(api.projects[":slug"].listings[":locale"].$get({ param: { slug, locale } })),
    }),
  /** A project's live links, each URL from its App Store id and its connection's provider token. */
  links: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "links"],
      queryFn: () => read(api.projects[":slug"].links.$get({ param: { slug } })),
    }),
  linkCounts: (slug: string, window: DayRange) =>
    queryOptions({
      queryKey: ["projects", slug, "links", "counts", window],
      queryFn: async () =>
        (await read(api.projects[":slug"].links.counts.$get({ param: { slug }, query: window })))
          .counts,
    }),
  /** A project's changes, newest first, each experiment's result beneath its change. */
  changes: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "changes"],
      queryFn: () => read(api.projects[":slug"].changes.$get({ param: { slug } })),
    }),
  /** A project's moments over the window from `from`, gathered, and its own dates. */
  moments: (slug: string, from: string) =>
    queryOptions({
      queryKey: ["projects", slug, "moments", from],
      queryFn: () => read(api.projects[":slug"].moments.$get({ param: { slug }, query: { from } })),
    }),
  /** A project's creators, the pipeline: every stage, counts and all. */
  creators: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "creators"],
      queryFn: async () =>
        (await read(api.projects[":slug"].creators.$get({ param: { slug }, query: {} }))).creators,
    }),
  /** One creator's page. Polled while their code is on its way, so it shows as it is made. */
  creator: (slug: string, id: string) =>
    queryOptions({
      queryKey: ["projects", slug, "creators", id],
      queryFn: () => read(api.projects[":slug"].creators[":id"].$get({ param: { slug, id } })),
      refetchInterval: 10_000,
    }),
  /** A project's payouts: its batches by month, the check, the year, and the year-end card. */
  payouts: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "payouts"],
      queryFn: () => read(api.projects[":slug"].payouts.$get({ param: { slug } })),
      refetchInterval: 10_000,
    }),
  /** The project's creator program, and its offer. */
  program: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "creators", "program"],
      queryFn: () => read(api.projects[":slug"].creators.program.$get({ param: { slug } })),
    }),
  /** The app's App Store plans, read through its App Store Connect connection when asked. */
  plans: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "creators", "program", "plans"],
      queryFn: () => read(api.projects[":slug"].creators.program.plans.$get({ param: { slug } })),
      staleTime: 5 * 60_000,
    }),
  /** A project's outreach: today against the cap, the mailbox, the queue, the threads, the suppressions. */
  outreach: (slug: string) =>
    queryOptions({
      queryKey: ["projects", slug, "outreach"],
      queryFn: () => read(api.projects[":slug"].outreach.$get({ param: { slug } })),
      refetchInterval: 30_000,
    }),
  /** One thread, its messages in order. */
  thread: (slug: string, id: string) =>
    queryOptions({
      queryKey: ["projects", slug, "outreach", "threads", id],
      queryFn: () =>
        read(api.projects[":slug"].outreach.threads[":id"].$get({ param: { slug, id } })),
      refetchInterval: 30_000,
    }),
  runs: (filter: RunFilter) =>
    queryOptions({
      queryKey: ["runs", "list", filter],
      queryFn: () => read(api.runs.$get({ query: asQuery(filter) })),
      refetchInterval: 5_000,
    }),
  runPages: (filter: RunFilter) =>
    infiniteQueryOptions({
      queryKey: ["runs", "pages", filter],
      queryFn: ({ pageParam }) =>
        read(api.runs.$get({ query: { ...asQuery(filter), cursor: pageParam ?? undefined } })),
      initialPageParam: null as string | null,
      getNextPageParam: (page) => page.nextCursor,
      refetchInterval: 5_000,
    }),
  run: (id: string) =>
    queryOptions({
      queryKey: ["runs", id],
      queryFn: async () => (await read(api.runs[":id"].$get({ param: { id } }))).run,
      // Poll while the run can still change.
      refetchInterval: (query) =>
        query.state.data && runIsActive[query.state.data.status] ? 1_000 : false,
    }),
  latest: (query: LatestRunQuery) =>
    queryOptions({
      queryKey: ["runs", "latest", query],
      queryFn: async () => (await read(api.runs.latest.$get({ query }))).run,
    }),
  previous: (id: string) =>
    queryOptions({
      queryKey: ["runs", id, "previous"],
      queryFn: async () => (await read(api.runs[":id"].previous.$get({ param: { id } }))).previous,
    }),
  history: (id: string) =>
    queryOptions({
      queryKey: ["runs", id, "history"],
      queryFn: async () => (await read(api.runs[":id"].history.$get({ param: { id } }))).history,
    }),
  connections: (slug: string) =>
    queryOptions({
      queryKey: ["connections", slug],
      queryFn: async () =>
        (await read(api.projects[":slug"].connections.$get({ param: { slug } }))).connections,
    }),
  /**
   * A project's imports. Keyed under its connections: saving, checking or
   * removing one changes what imports, so the same refresh reaches both.
   */
  imports: (slug: string) =>
    queryOptions({
      queryKey: ["connections", slug, "imports"],
      queryFn: async () =>
        (await read(api.projects[":slug"].imports.$get({ param: { slug } }))).imports,
      // Poll while an import can still change.
      refetchInterval: (query) =>
        query.state.data?.some((row) => row.last && importIsActive[row.last.status])
          ? 2_000
          : false,
    }),
  failingConnections: () =>
    queryOptions({
      queryKey: ["connections", "failing"],
      queryFn: async () => (await read(api.connections.failing.$get())).connections,
      refetchInterval: 30_000,
    }),
  /** Every proposal, newest first: the waiting ones on top of the Waiting page, the decided below. */
  proposals: () =>
    queryOptions({
      queryKey: ["proposals"],
      queryFn: async () => (await read(api.proposals.$get())).proposals,
      refetchInterval: 15_000,
    }),
  /** How many proposals wait on the owner: the sidebar's count and home's card. */
  waiting: () =>
    queryOptions({
      queryKey: ["proposals", "count"],
      queryFn: async () => (await read(api.proposals.count.$get())).waiting,
      refetchInterval: 30_000,
    }),
  agents: () =>
    queryOptions({
      queryKey: ["agents"],
      queryFn: async () => (await read(api.agents.$get())).agents,
    }),
  agent: (name: string) =>
    queryOptions({
      queryKey: ["agents", name],
      queryFn: () => read(api.agents[":name"].$get({ param: { name } })),
    }),
  /** The door from its registries: its address, the scopes and what each opens, the caps. */
  door: () =>
    queryOptions({
      queryKey: ["door"],
      queryFn: () => read(api.door.$get()),
      staleTime: Number.POSITIVE_INFINITY,
    }),
  tasks: () =>
    queryOptions({
      queryKey: ["tasks"],
      queryFn: async () => (await read(api.tasks.$get())).tasks,
      refetchInterval: 15_000,
    }),
  watches: (project: string | undefined) =>
    queryOptions({
      queryKey: ["watches", project ?? null],
      queryFn: async () => (await read(api.watches.$get({ query: { project } }))).watches,
    }),
  watch: (id: string) =>
    queryOptions({
      queryKey: ["watches", "one", id],
      queryFn: () => read(api.watches[":id"].$get({ param: { id } })),
      refetchInterval: 10_000,
    }),
};
