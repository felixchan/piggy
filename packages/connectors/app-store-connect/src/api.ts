import { z } from "zod";
import {
  API_URL,
  type AppStoreConnectSecret,
  type AppStoreConnectSettings,
  signToken,
} from "./connector.ts";

/** Apple's error body, JSON:API: each error's status, code, title and detail. */
const AppleErrors = z.object({
  errors: z
    .array(
      z.object({
        status: z.string().optional(),
        code: z.string().optional(),
        title: z.string().optional(),
        detail: z.string().optional(),
      }),
    )
    .min(1),
});

/** App Store Connect refused a call: its status, and its first error's code, title and detail. */
export class AppleRefused extends Error {
  override readonly name = "AppleRefused";
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly title: string | null,
    readonly detail: string | null,
  ) {
    const said = [title, detail].filter(Boolean).join(" ");
    super(`App Store Connect answered ${status}${said ? `: ${said}` : ""}`);
  }
}

/** App Store Connect answered with a body that isn't the one its documentation shows. */
export class AppleResponseError extends Error {
  override readonly name = "AppleResponseError";
}

/** The refusal a failed reply carries, read from Apple's error body where it has one. */
export const refusalOf = async (response: Response): Promise<AppleRefused> => {
  const body = AppleErrors.safeParse(await response.json().catch(() => undefined));
  const first = body.data?.errors[0];
  return new AppleRefused(
    response.status,
    first?.code ?? null,
    first?.title ?? null,
    first?.detail ?? null,
  );
};

/** What a signed call needs: the connection's settings and key, and the gentle fetch. */
export interface AppleContext {
  settings: Pick<AppStoreConnectSettings, "issuerId" | "keyId">;
  secret: AppStoreConnectSecret;
  fetch: typeof fetch;
  signal: AbortSignal;
}

/** A JSON:API list page: its items, anything included beside them, and the next page's address. */
const pageOf = <T extends z.ZodType, I extends z.ZodType>(item: T, included: I) =>
  z.object({
    data: z.array(item),
    included: z.array(included).optional(),
    links: z.object({ next: z.url().optional() }).optional(),
  });

/**
 * The App Store Connect API's resources, each call signed afresh with the
 * connector's own token (`signToken`). A refusal is `AppleRefused`; a body
 * unlike the documentation's is `AppleResponseError`.
 */
export const appleApi = ({ settings, secret, fetch, signal }: AppleContext) => {
  const send = async (method: string, path: string, body?: unknown): Promise<Response> => {
    const url = path.startsWith("https://") ? path : `${API_URL}${path}`;
    const response = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${await signToken(settings, secret)}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    if (!response.ok) throw await refusalOf(response);
    return response;
  };

  const parsed = <T extends z.ZodType>(schema: T, path: string, value: unknown): z.output<T> => {
    const result = schema.safeParse(value);
    if (!result.success) {
      const where = new URL(path, API_URL).pathname;
      throw new AppleResponseError(
        `App Store Connect answered ${where} with something else: ${z.prettifyError(result.error)}`,
      );
    }
    return result.data;
  };

  return {
    /** One call's JSON reply, read by a schema of only the fields used. */
    json: async <T extends z.ZodType>(
      schema: T,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<z.output<T>> =>
      parsed(schema, path, await (await send(method, path, body)).json().catch(() => undefined)),

    /** A call whose reply carries nothing Piggy reads. */
    call: async (method: string, path: string, body?: unknown): Promise<void> => {
      await send(method, path, body);
    },

    /** A reply that is text (a CSV), as it came. */
    text: async (path: string): Promise<string> => (await send("GET", path)).text(),

    /** Every item of a list, and everything included beside them, page after page. */
    list: async <T extends z.ZodType, I extends z.ZodType>(
      item: T,
      path: string,
      included: I,
    ): Promise<{ data: z.output<T>[]; included: z.output<I>[] }> => {
      const out: { data: z.output<T>[]; included: z.output<I>[] } = { data: [], included: [] };
      for (let next: string | undefined = path; next !== undefined; ) {
        const page: z.output<ReturnType<typeof pageOf<T, I>>> = parsed(
          pageOf(item, included),
          next,
          await (await send("GET", next)).json().catch(() => undefined),
        );
        out.data.push(...page.data);
        out.included.push(...(page.included ?? []));
        next = page.links?.next;
      }
      return out;
    },
  };
};

export type AppleApi = ReturnType<typeof appleApi>;
