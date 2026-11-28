import { USER_AGENT } from "@piggy/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gentleFetch, retryAfterOf } from "./gentle.ts";
import { limitOf, rates } from "./rates.ts";
import { replayFetch } from "./replay.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const settled = async <T>(promises: Promise<T>[]) => {
  const done = new Set<number>();
  for (const [i, p] of promises.entries()) {
    p.then(() => done.add(i));
  }
  await vi.advanceTimersByTimeAsync(0);
  return done;
};

describe("the gentle fetch", () => {
  const ok = vi.fn(async () => new Response("ok"));

  it("makes the 21st call in a minute to itunes.apple.com wait", async () => {
    const fetch = gentleFetch(ok, rates);
    const calls = Array.from({ length: 21 }, () => fetch("https://itunes.apple.com/search?term=a"));
    let done = await settled(calls);
    expect(done.size).toBe(20);
    expect(done.has(20)).toBe(false);

    // Twenty a minute is one every three seconds.
    await vi.advanceTimersByTimeAsync(2_999);
    done = await settled(calls);
    expect(done.has(20)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    done = await settled(calls);
    expect(done.has(20)).toBe(true);
  });

  it("keeps each host's bucket apart", async () => {
    const fetch = gentleFetch(ok, rates);
    const apple = Array.from({ length: 21 }, () => fetch("https://itunes.apple.com/search"));
    const other = fetch("https://example.com/");
    const done = await settled([...apple, other]);
    expect(done.has(21)).toBe(true);
    expect(done.has(20)).toBe(false);
  });
});

describe("a host that limits its paths apart", () => {
  const ok = vi.fn(async () => new Response("ok"));
  const charts = "https://api.revenuecat.com/v2/projects/proj1/charts/actives";
  const customers = "https://api.revenuecat.com/v2/projects/proj1/customers";

  it("keeps each limit's bucket apart, though both are one host", async () => {
    const fetch = gentleFetch(ok, rates);
    const charted = Array.from({ length: 21 }, () => fetch(charts));
    const listed = Array.from({ length: 30 }, () => fetch(customers));
    const done = await settled([...charted, ...listed]);
    // Charts are sent twenty a minute; the customers' calls never wait behind them.
    expect(done.has(19)).toBe(true);
    expect(done.has(20)).toBe(false);
    for (let i = 21; i < 51; i += 1) expect(done.has(i)).toBe(true);
  });

  it("finds a path's limit by its segments, `*` standing for one", () => {
    const at = (url: string) => limitOf(new URL(url), rates);
    expect(at(charts)).toEqual({
      bucket: "api.revenuecat.com charts and metrics",
      perMinute: 20,
    });
    expect(at("https://api.revenuecat.com/v2/projects/p/subscriptions/s/transactions")).toEqual({
      bucket: "api.revenuecat.com customer information",
      perMinute: 240,
    });
    // Neither: the host's own bucket, at the default.
    expect(at("https://api.revenuecat.com/v2/projects/p/apps")).toEqual({
      bucket: "api.revenuecat.com",
      perMinute: 60,
    });
    expect(at("https://api.revenuecat.com/v2/projects/p/chartsx").bucket).toBe(
      "api.revenuecat.com",
    );
  });
});

describe("a 429", () => {
  const answering = (...replies: Response[]) => {
    const asked: number[] = [];
    const inner = vi.fn(async () => {
      asked.push(Date.now());
      return replies.shift() ?? new Response("ok");
    });
    return { inner, asked };
  };
  const tooMany = (retryAfter: string) =>
    new Response("slow down", { status: 429, headers: { "retry-after": retryAfter } });

  it("is waited out for as long as its Retry-After says, then asked again", async () => {
    const { inner, asked } = answering(tooMany("2"));
    const call = gentleFetch(inner, rates)("https://api.revenuecat.com/v2/projects/p/customers");
    expect((await settled([call])).has(0)).toBe(false);
    await vi.advanceTimersByTimeAsync(1_999);
    expect((await settled([call])).has(0)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await call).status).toBe(200);
    expect(asked).toHaveLength(2);
    expect((asked[1] ?? 0) - (asked[0] ?? 0)).toBe(2_000);
  });

  it("is the answer when it asks longer than Piggy waits, or says nothing", async () => {
    const long = answering(tooMany("600"));
    expect((await gentleFetch(long.inner, rates)("https://a.test/")).status).toBe(429);
    const silent = answering(new Response(null, { status: 429 }));
    expect((await gentleFetch(silent.inner, rates)("https://a.test/")).status).toBe(429);
    expect(long.asked.length + silent.asked.length).toBe(2);
  });

  it("reads Retry-After as seconds or as a date", () => {
    const now = Date.parse("2026-10-30T12:00:00Z");
    expect(retryAfterOf(tooMany("30"), now)).toBe(30_000);
    expect(retryAfterOf(tooMany("Fri, 30 Oct 2026 12:00:45 GMT"), now)).toBe(45_000);
    expect(retryAfterOf(new Response(null, { status: 503 }), now)).toBeUndefined();
  });
});

describe("who is asking", () => {
  it("is core's USER_AGENT on every request, unless the caller sets one", async () => {
    const agents: (string | null)[] = [];
    const inner = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      agents.push(new Headers(init?.headers).get("user-agent"));
      return new Response("ok");
    });
    const fetch = gentleFetch(inner, rates);
    await fetch("https://example.com/", { headers: { accept: "text/html" } });
    await fetch("https://example.com/", { headers: { "User-Agent": "Mine/1" } });
    expect(agents).toEqual([USER_AGENT, "Mine/1"]);
    expect(USER_AGENT).toBe("Piggy/0.1 (+https://github.com/felixchan/piggy)");
  });
});

describe("a redirect", () => {
  const moved = replayFetch([
    {
      url: "https://slow.test/old",
      status: 301,
      headers: { location: "/new" },
      body: null,
    },
    { url: "https://slow.test/new", body: { here: true } },
  ]);
  const table = { default: 60, hosts: { "slow.test": 2 } };

  it("is followed by the gentle fetch itself, to the place it names", async () => {
    const response = await gentleFetch(moved, table)("https://slow.test/old");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ here: true });
  });

  it("takes a token for each hop: a replayed 301 counts as two calls", async () => {
    const fetch = gentleFetch(moved, table);
    expect((await settled([fetch("https://slow.test/old")])).has(0)).toBe(true);
    // Two a minute: the 301 and its hop spent both, so the next call waits.
    const next = [fetch("https://slow.test/new")];
    expect((await settled(next)).has(0)).toBe(false);
    await vi.advanceTimersByTimeAsync(29_999);
    expect((await settled(next)).has(0)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect((await settled(next)).has(0)).toBe(true);
  });

  it("asks again with GET after a 303, and as asked after a 307", async () => {
    const asked: string[] = [];
    const inner = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      asked.push(`${init?.method} ${url} ${init?.body ? "body" : "none"}`);
      const path = new URL(String(url)).pathname;
      const status = { "/see": 303, "/keep": 307 }[path];
      return status
        ? new Response(null, { status, headers: { location: "/done" } })
        : new Response("ok");
    });
    const fetch = gentleFetch(inner, table);
    await fetch("https://a.test/see", { method: "POST", body: "x=1" });
    await fetch("https://a.test/keep", { method: "POST", body: "x=1" });
    expect(asked).toEqual([
      "POST https://a.test/see body",
      "GET https://a.test/done none",
      "POST https://a.test/keep body",
      "POST https://a.test/done body",
    ]);
  });

  it("is given up after five hops", async () => {
    const loop = replayFetch([
      { url: "https://loop.test/", status: 302, headers: { location: "/" }, body: null },
    ]);
    await expect(gentleFetch(loop, rates)("https://loop.test/")).rejects.toThrow(
      /more than 5 redirects/,
    );
  });
});

describe("the replay fetch", () => {
  it("answers from a recording by host and path, whatever the query", async () => {
    const fetch = replayFetch([
      { url: "https://itunes.apple.com/search", body: { resultCount: 0 } },
    ]);
    const response = await fetch("https://itunes.apple.com/search?term=anything&country=au");
    expect(await response.json()).toEqual({ resultCount: 0 });
  });

  it("answers the most specific recording whose query the request carries", async () => {
    const fetch = replayFetch([
      { url: "https://example.com/hints", body: { any: true } },
      { url: "https://example.com/hints?term=uv%20index", body: { term: "uv index" } },
      { url: "https://example.com/hints?term=uv", body: { term: "uv" } },
    ]);
    const answer = async (url: string) => (await fetch(url)).json();
    expect(await answer("https://example.com/hints?client=x&term=uv")).toEqual({ term: "uv" });
    expect(await answer("https://example.com/hints?term=uv+index")).toEqual({ term: "uv index" });
    expect(await answer("https://example.com/hints?term=sunscreen")).toEqual({ any: true });
  });

  it("refuses a query it has not recorded when every recording names one", async () => {
    const fetch = replayFetch([{ url: "https://example.com/hints?term=uv", body: {} }]);
    await expect(fetch("https://example.com/hints?term=uv%20a")).rejects.toThrow(/no recording/);
  });

  it("answers a POST by the fields its JSON body carries, the most specific first", async () => {
    const url = "https://example.com/query";
    const fetch = replayFetch([
      { url, body: { any: true } },
      { url, sent: { dimensions: ["date", "page"] }, body: { page: 0 } },
      { url, sent: { dimensions: ["date", "page"], startRow: 2 }, body: { page: 1 } },
    ]);
    const answer = async (sent: unknown) =>
      (await fetch(url, { method: "POST", body: JSON.stringify(sent) })).json();
    expect(await answer({ startRow: 0, dimensions: ["date", "page"] })).toEqual({ page: 0 });
    expect(await answer({ dimensions: ["date", "page"], startRow: 2 })).toEqual({ page: 1 });
    expect(await answer({ dimensions: ["page", "date"], startRow: 2 })).toEqual({ any: true });
    expect(await answer("not an object")).toEqual({ any: true });
  });

  it("refuses a body it has not recorded when every recording names one", async () => {
    const url = "https://example.com/query";
    const fetch = replayFetch([{ url, sent: { startRow: 0 }, body: {} }]);
    await expect(fetch(url, { method: "POST", body: '{"startRow":5}' })).rejects.toThrow(
      /no recording/,
    );
  });

  it("replays a text reply as it came, with its content type", async () => {
    const fetch = replayFetch([
      { url: "https://example.com/plist", text: "<plist/>", contentType: "text/xml" },
    ]);
    const response = await fetch("https://example.com/plist");
    expect(response.headers.get("content-type")).toBe("text/xml");
    expect(await response.text()).toBe("<plist/>");
  });

  it("replays a file's bytes as they came, with their content type", async () => {
    const bytes = new Uint8Array([0x1f, 0x8b, 0x08, 0x00]);
    const fetch = replayFetch([
      { url: "https://example.com/part.gz", bytes, contentType: "application/gzip" },
    ]);
    const response = await fetch("https://example.com/part.gz");
    expect(response.headers.get("content-type")).toBe("application/gzip");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it("never reaches the network for what it has not recorded", async () => {
    const fetch = replayFetch([]);
    await expect(fetch("https://itunes.apple.com/lookup?id=1")).rejects.toThrow(/no recording/);
  });
});
