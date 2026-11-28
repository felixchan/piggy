/**
 * **The go host's limits, each a row**: how many a network
 * may ask for in a window. A network is a keyed hash of the visitor's
 * address, never the address, kept no longer than its window. Over a
 * limit, the word check answers 429.
 */
export const limits = {
  wordCheck: { window: "hour", max: 30 },
} as const satisfies Record<string, { window: "hour" | "day"; max: number }>;
export type LimitKey = keyof typeof limits;

const HOUR_MS = 3_600_000;
const windowMs = { hour: HOUR_MS, day: 24 * HOUR_MS } as const;

/** The window a moment falls in: its start, and when its count is deleted (its end). */
export const windowOf = (limit: LimitKey, now: Date): { start: Date; expiresAt: Date } => {
  const ms = windowMs[limits[limit].window];
  const start = new Date(Math.floor(now.getTime() / ms) * ms);
  return { start, expiresAt: new Date(start.getTime() + ms) };
};

/** A limit's key for one network: the limit's name and the network's hash. */
export const limitKey = (limit: LimitKey, network: string): string => `${limit}:${network}`;

/** Whether a count is over its limit. */
export const over = (limit: LimitKey, count: number): boolean => count > limits[limit].max;
