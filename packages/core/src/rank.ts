/** One thing's move between two runs of the same ranked question. */
export type Move =
  | { kind: "new" }
  | { kind: "gone" }
  | { kind: "up" | "down" | "same"; by: number };

/** One entry of a ranked list, by what identifies it across runs. */
export interface Ranked<K> {
  key: K;
  /** 1-based. */
  rank: number;
}

export interface RankMove<K> {
  key: K;
  /** Its rank now; null when it has gone. */
  rank: number | null;
  /** Its rank before; null when it is new. */
  previousRank: number | null;
  move: Move;
}

const moveBetween = (before: number | null, now: number | null): Move => {
  if (before === null) return { kind: "new" };
  if (now === null) return { kind: "gone" };
  const by = before - now;
  return { kind: by > 0 ? "up" : by < 0 ? "down" : "same", by: Math.abs(by) };
};

/**
 * Each entry's move from `previous` to `current`: the entries of `current`
 * in their order, then the ones that have gone, in their old order. Any
 * tool whose output is a ranked list compares through this.
 */
export const rankMoves = <K>(
  previous: readonly Ranked<K>[],
  current: readonly Ranked<K>[],
): RankMove<K>[] => {
  const before = new Map(previous.map((entry) => [entry.key, entry.rank]));
  const now = new Set(current.map((entry) => entry.key));
  const present = current.map((entry) => ({
    key: entry.key,
    rank: entry.rank,
    previousRank: before.get(entry.key) ?? null,
  }));
  const gone = previous
    .filter((entry) => !now.has(entry.key))
    .map((entry) => ({ key: entry.key, rank: null, previousRank: entry.rank }));
  return [...present, ...gone].map((entry) => ({
    ...entry,
    move: moveBetween(entry.previousRank, entry.rank),
  }));
};
