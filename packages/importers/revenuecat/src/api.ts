import type { RevenueCatSecret, RevenueCatSettings } from "@piggy/connector-revenuecat";
import { API_URL } from "@piggy/connector-revenuecat";
import type { ImporterContext } from "@piggy/core";
import { z } from "zod";

/** What every call is given: the connection opened, and the gentle fetch. */
export type Context = ImporterContext<RevenueCatSettings, RevenueCatSecret>;

/** RevenueCat answered with an error, or with a body Piggy doesn't read. The import fails with it. */
export class RevenueCatResponseError extends Error {
  override readonly name = "RevenueCatResponseError";
}

const project = (projectId: string) => `${API_URL}/projects/${encodeURIComponent(projectId)}`;

/** Every address the importer reads, from RevenueCat's API v2 reference (read 2026-10-30). */
export const urls = {
  chartOptions: (projectId: string, chart: string) =>
    `${project(projectId)}/charts/${chart}/options`,
  chart: (projectId: string, chart: string) => `${project(projectId)}/charts/${chart}`,
  customers: (projectId: string) => `${project(projectId)}/customers`,
  /** The Subscription page's list reply names this as its own `url`. */
  subscriptions: (projectId: string, customerId: string) =>
    `${project(projectId)}/customers/${encodeURIComponent(customerId)}/subscriptions`,
  transactions: (projectId: string, subscriptionId: string) =>
    `${project(projectId)}/subscriptions/${encodeURIComponent(subscriptionId)}/transactions`,
};

/** An address with its query. */
export const withQuery = (url: string, query: Record<string, string>): string =>
  `${url}?${new URLSearchParams(query)}`;

/** RevenueCat's error body: only what the message reads. */
const ErrorBody = z.object({ message: z.string() });

/** One call: the secret key as a bearer token, and the reply checked against `schema`. */
export const get = async <T>(ctx: Context, url: string, schema: z.ZodType<T>): Promise<T> => {
  const response = await ctx.fetch(url, {
    headers: { authorization: `Bearer ${ctx.secret.apiKey}`, accept: "application/json" },
    signal: ctx.signal,
  });
  const body: unknown = await response.json().catch(() => undefined);
  const where = new URL(url).pathname;
  if (!response.ok) {
    const error = ErrorBody.safeParse(body);
    throw new RevenueCatResponseError(
      `RevenueCat answered ${response.status} for ${where}${error.success ? `: ${error.data.message}` : ""}`,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new RevenueCatResponseError(
      `RevenueCat's reply for ${where} isn't what Piggy reads: ${z.prettifyError(parsed.error)}`,
    );
  }
  return parsed.data;
};

/** Most items a list page holds (RevenueCat clamps `limit` to 1–100). */
export const PAGE_SIZE = 100;

const origin = new URL(API_URL).origin;

/**
 * Every item of a list, page by page: `limit`, then each reply's
 * `next_page` (a path carrying `starting_after`) until it has none.
 */
export async function* pages<T>(
  ctx: Context,
  url: string,
  item: z.ZodType<T>,
  query: Record<string, string> = {},
): AsyncIterable<T> {
  const List = z.object({ items: z.array(item), next_page: z.string().min(1).nullish() });
  let next: string | undefined = withQuery(url, { ...query, limit: String(PAGE_SIZE) });
  while (next) {
    const page: z.output<typeof List> = await get(ctx, next, List);
    yield* page.items;
    next = page.next_page ? new URL(page.next_page, origin).toString() : undefined;
  }
}
