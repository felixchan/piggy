/** One limit a host sets on some of its paths. In a prefix, `*` stands for one path segment. */
export interface PathLimit {
  perMinute: number;
  prefixes: readonly string[];
}

export interface Rates {
  /** Calls a minute to a host the table doesn't name. */
  default: number;
  /** Calls a minute to each host named. */
  hosts: Record<string, number>;
  /** Hosts that limit some of their paths apart: each limit, by name, is a bucket of its own. */
  paths?: Record<string, Record<string, PathLimit>>;
}

/**
 * How many calls a minute each host is sent, at most. Apple's search api is
 * rate-limited to roughly twenty a minute. The
 * store's web page is read at ten. App Store Connect's api
 * is asked at sixty. Search Console's Search Analytics
 * is asked at thirty. A host not named here gets the
 * default.
 *
 * Gmail's API is asked at thirty: its quota is per user, a few hundred
 * units a second, a send costing 100 (Gmail API's "Usage limits"), and the
 * outbox sends one message a mailbox a minute at most.
 *
 * RevenueCat limits each domain of its api per key (its Charts & Metrics
 * and Customer Information pages, read 2026-10-30): charts at 25 a minute,
 * customers and their subscriptions at 480. Both are one host, so each is
 * a limit of its own, sent a little under.
 *
 * Mercury's api, in production and its sandbox, is asked at thirty: the
 * documentation names no limit, and its
 * calls move money, so it is asked gently.
 *
 * Amazon SES's api, in us-east-2 where Tidewise's SES identity is verified, is
 * asked at sixty: SES limits an account's sends by the second, and the
 * portal's email is a few a day.
 */
export const rates: Rates = {
  default: 60,
  hosts: {
    "itunes.apple.com": 20,
    "search.itunes.apple.com": 20,
    "apps.apple.com": 10,
    "api.appstoreconnect.apple.com": 60,
    "suggestqueries.google.com": 20,
    "www.googleapis.com": 30,
    "api.mercury.com": 30,
    "api-sandbox.mercury.com": 30,
    "gmail.googleapis.com": 30,
    "email.us-east-2.amazonaws.com": 60,
  },
  paths: {
    "api.revenuecat.com": {
      "charts and metrics": {
        perMinute: 20,
        prefixes: ["/v2/projects/*/charts", "/v2/projects/*/metrics"],
      },
      "customer information": {
        perMinute: 240,
        prefixes: ["/v2/projects/*/customers", "/v2/projects/*/subscriptions"],
      },
    },
  },
};

/** How many calls a minute `host` is sent: its row, or the default. */
export const perMinuteOf = (host: string, table: Rates = rates): number =>
  table.hosts[host] ?? table.default;

const segmentsOf = (path: string) => path.split("/").filter(Boolean);

const startsWith = (path: readonly string[], prefix: string) =>
  segmentsOf(prefix).every(
    (segment, i) => i < path.length && (segment === "*" || segment === path[i]),
  );

/** The bucket a request takes its token from: a limit of its host's paths, or its host's own. */
export const limitOf = (url: URL, table: Rates = rates): { bucket: string; perMinute: number } => {
  const path = segmentsOf(url.pathname);
  const found = Object.entries(table.paths?.[url.host] ?? {}).find(([, limit]) =>
    limit.prefixes.some((prefix) => startsWith(path, prefix)),
  );
  return found
    ? { bucket: `${url.host} ${found[0]}`, perMinute: found[1].perMinute }
    : { bucket: url.host, perMinute: perMinuteOf(url.host, table) };
};
