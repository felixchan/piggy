import type { LedgerSource, MetricKey, SubscriberEvent, SubscriberEventType } from "@piggy/core";

/** What the sight reads of an event. */
export type SightedEvent = Pick<SubscriberEvent, "source" | "type" | "occurredAt">;

/** The earliest moment a date holds: a daily import walks the whole history. */
const ALWAYS = new Date(-8_640_000_000_000_000);

const later = (a: Date, b: Date) => (a > b ? a : b);
const earlier = (a: Date, b: Date) => (a < b ? a : b);

/** What the ledger can see of the subscribers' events. */
export interface Sight {
  /**
   * From when the ledger holds every event of these types: null when some
   * type has never been delivered. A type a source's daily import sees is
   * held for all time once it has imported; a type only its webhook sees,
   * from the first event the webhook delivered.
   */
  heldFrom: (types: readonly SubscriberEventType[]) => Date | null;
  /** Whether the ledger holds every event of these types from `moment` on. */
  holds: (types: readonly SubscriberEventType[], moment: Date) => boolean;
  /** The sources whose webhook alone would deliver the types not held: what to switch on. */
  webhooksFor: (types: readonly SubscriberEventType[]) => LedgerSource[];
  /** The source that reports a metric, if any declares it. */
  sourceOf: (metric: MetricKey) => LedgerSource | undefined;
  /** The first source that declares one of these event types, if any. */
  sourceOfEvents: (types: readonly SubscriberEventType[]) => LedgerSource | undefined;
}

/**
 * The ledger's sight, from what each source declares and the events it
 * holds. A source's webhook is taken to be delivering from its first event
 * of a type its daily import can't see.
 */
export const sightOf = (
  sources: readonly LedgerSource[],
  events: readonly SightedEvent[],
): Sight => {
  const webhookFrom = new Map<string, Date>();
  for (const declared of sources) {
    const daily = new Set(declared.dailyEvents);
    for (const event of events) {
      if (event.source !== declared.source || daily.has(event.type)) continue;
      const first = webhookFrom.get(declared.source);
      webhookFrom.set(declared.source, first ? earlier(first, event.occurredAt) : event.occurredAt);
    }
  }
  /** From when one type is held, by the source that holds it longest. */
  const typeFrom = (type: SubscriberEventType): Date | null => {
    let from: Date | null = null;
    for (const declared of sources) {
      if (!declared.events.includes(type)) continue;
      const own = declared.dailyEvents.includes(type)
        ? declared.imported
          ? ALWAYS
          : null
        : (webhookFrom.get(declared.source) ?? null);
      if (own && (from === null || own < from)) from = own;
    }
    return from;
  };
  const heldFrom = (types: readonly SubscriberEventType[]) =>
    types.reduce<Date | null>((from, type) => {
      const own = typeFrom(type);
      return from === null || own === null ? null : later(from, own);
    }, ALWAYS);
  return {
    heldFrom,
    holds: (types, moment) => {
      const from = heldFrom(types);
      return from !== null && from <= moment;
    },
    webhooksFor: (types) =>
      sources.filter((declared) =>
        types.some(
          (type) =>
            typeFrom(type) === null &&
            declared.events.includes(type) &&
            !declared.dailyEvents.includes(type),
        ),
      ),
    sourceOf: (metric) => sources.find((declared) => declared.metrics.includes(metric)),
    sourceOfEvents: (types) =>
      sources.find((declared) => types.some((type) => declared.events.includes(type))),
  };
};
