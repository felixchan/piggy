import { USER_AGENT } from "@piggy/core";
import { TokenBucket } from "./bucket.ts";
import { limitOf, type Rates } from "./rates.ts";

/** How many redirects one call follows before it gives up. */
const MAX_REDIRECTS = 5;

/** How many times one request waits out a 429 before the 429 is the answer. */
const MAX_WAITS = 3;

/** The longest a 429's `Retry-After` is waited out; a longer one is the answer. */
const MAX_RETRY_AFTER_MS = 120_000;

/** One hop's request: where it goes, and how it is asked. */
interface Hop {
  url: URL;
  method: string;
  body: ArrayBuffer | undefined;
}

const asGet = (hop: Hop): Hop => ({ ...hop, method: "GET", body: undefined });

/**
 * What each redirect status does to the request it answers: 303, and 301
 * or 302 after a POST, ask again with GET and no body; 307 and 308 ask
 * again as asked.
 */
const redirects: Record<number, (hop: Hop) => Hop> = {
  301: (hop) => (hop.method === "POST" ? asGet(hop) : hop),
  302: (hop) => (hop.method === "POST" ? asGet(hop) : hop),
  303: (hop) => (hop.method === "HEAD" ? hop : asGet(hop)),
  307: (hop) => hop,
  308: (hop) => hop,
};

/** The host kept redirecting. */
export class TooManyRedirects extends Error {
  override readonly name = "TooManyRedirects";
}

/**
 * How long a 429 asks to be left alone, in milliseconds: its `Retry-After`,
 * in seconds or as a date. Undefined when it doesn't say, or asks longer
 * than Piggy waits.
 */
export const retryAfterOf = (response: Response, now = Date.now()): number | undefined => {
  const header = response.headers.get("retry-after");
  if (response.status !== 429 || header === null) return undefined;
  const wait = /^\d+$/.test(header.trim()) ? Number(header) * 1000 : Date.parse(header) - now;
  return Number.isFinite(wait) && wait <= MAX_RETRY_AFTER_MS ? Math.max(wait, 0) : undefined;
};

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

/**
 * A fetch that never floods a host: each host has its own bucket, from the
 * rate table, and a host that limits some of its paths apart has a bucket
 * for each limit. It says who is asking: core's `USER_AGENT` on every
 * request, unless the caller sets its own.
 *
 * **A redirect is a request.** It follows redirects itself, taking a token
 * from the next host's bucket for each hop, so a host set at ten a minute is
 * sent ten. Every hop is a plain `(url, init)` call to `inner`, with
 * `redirect: "manual"`.
 *
 * **A 429 is honoured.** When it says how long to wait (`Retry-After`), the
 * request waits that long and asks again, with a token, up to three times.
 */
export const gentleFetch = (inner: typeof fetch, table: Rates): typeof fetch => {
  const buckets = new Map<string, TokenBucket>();
  const bucketFor = (url: URL) => {
    const { bucket: key, perMinute } = limitOf(url, table);
    const bucket = buckets.get(key) ?? new TokenBucket(perMinute);
    buckets.set(key, bucket);
    return bucket;
  };
  /** One hop: a token, then the call, again after each 429 that says how long to wait. */
  const ask = async (hop: Hop, headers: Headers, signal: AbortSignal): Promise<Response> => {
    for (let waits = 0; ; waits += 1) {
      await bucketFor(hop.url).take();
      const response = await inner(hop.url.toString(), {
        method: hop.method,
        headers,
        body: hop.body,
        signal,
        redirect: "manual",
      });
      const wait = retryAfterOf(response);
      if (wait === undefined || waits === MAX_WAITS) return response;
      await response.body?.cancel();
      await pause(wait, signal);
    }
  };
  return async (input, init) => {
    const asked = new Request(input, init);
    const { signal } = asked;
    const headers = new Headers({ "user-agent": USER_AGENT, ...Object.fromEntries(asked.headers) });
    let hop: Hop = {
      url: new URL(asked.url),
      method: asked.method,
      body: asked.body ? await asked.arrayBuffer() : undefined,
    };
    for (let count = 0; ; count += 1) {
      const response = await ask(hop, headers, signal);
      const follow = redirects[response.status];
      const location = response.headers.get("location");
      if (!follow || !location) return response;
      if (count === MAX_REDIRECTS) {
        throw new TooManyRedirects(`more than ${MAX_REDIRECTS} redirects from ${asked.url}`);
      }
      hop = { ...follow(hop), url: new URL(location, hop.url) };
    }
  };
};
