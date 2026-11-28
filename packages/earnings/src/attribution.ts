import { type EarningEvent, production } from "./events.ts";

/**
 * **The attribution sources, in order.** Each reads one field of an event,
 * and the caller's map for it names the creator that value belongs to. At
 * the same instant, the earlier source wins. A new way to attribute is a
 * row here.
 *
 * One source today: the creator's word the
 * app recorded as RevenueCat's `$campaign`, on either platform. Apple names
 * only the program's one offer on a transaction, never the code typed, so
 * the offer names no creator; Apple's own per-code counts check the word
 * instead (`redemptionCheck`).
 */
export const attributionSources = [
  /** The creator's word the app recorded (`maya`, `luna`) to its creator. */
  { source: "campaign", read: (event: EarningEvent) => event.campaign },
] as const;

export type AttributionSource = (typeof attributionSources)[number]["source"];

/** Each source's map, from the value it reads to a creator. A source with no map recognizes nothing. */
export type CreatorsBySource = Partial<Record<AttributionSource, ReadonlyMap<string, string>>>;

/** Whose a subscriber is, and how that was found. */
export interface Attribution {
  subscriber: string;
  creator: string;
  source: AttributionSource;
  /** The event that named the creator. */
  eventId: string;
  at: Date;
}

/**
 * **Each subscriber's creator:** the creator of the first production event,
 * by time, that any source recognizes; at the same instant, the sources'
 * order decides. Later events never change it. A subscriber no source
 * recognizes is not in the result.
 */
export const attribute = (
  events: readonly EarningEvent[],
  sources: CreatorsBySource,
): Map<string, Attribution> => {
  const recognized = production(events).flatMap((event) =>
    attributionSources.flatMap(({ source, read }, rank) => {
      const value = read(event);
      const creator = value === null ? undefined : sources[source]?.get(value);
      if (creator === undefined) return [];
      const { subscriber, eventId, occurredAt: at } = event;
      return [{ rank, attribution: { subscriber, creator, source, eventId, at } }];
    }),
  );
  const first = (a: (typeof recognized)[number], b: (typeof recognized)[number]) =>
    a.attribution.at.getTime() - b.attribution.at.getTime() || a.rank - b.rank;
  const found = new Map<string, Attribution>();
  for (const { attribution } of recognized.sort(first)) {
    if (!found.has(attribution.subscriber)) found.set(attribution.subscriber, attribution);
  }
  return found;
};
