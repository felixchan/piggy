import type { ProjectContext } from "@piggy/core";
import { collect, type Suggestions, selfRank, shared } from "@piggy/suggestions";
import { type Crowding, crowding, type SearchOutput } from "@piggy/tool-appstore-search";
import {
  ageOf,
  ages,
  indexed,
  type Latest,
  type LatestRun,
  type RunRef,
  runsIn,
} from "./latest.ts";
import { type Place, placeKey, placesOf, termKey } from "./sources.ts";

/** One cell of a row: "not run", or what its run says, linked to it. */
export type Cell<T> =
  | { kind: "not run" }
  | {
      kind: "run";
      run: RunRef;
      /** Whether the run is older than `ages.shown`, so its age is shown. */
      stale: boolean;
      value: T;
    };

/** One of the apps that rank for a term. */
export interface Ranked {
  rank: number;
  appId: number;
  name: string;
  /** Whether it is one of the project's competitors. */
  competitor: boolean;
}

/** Who ranks for a term: the top few, and where the project's own app is. */
export interface WhoRanks {
  top: Ranked[];
  /**
   * The project's own app: its rank, or null when it is not among the `of`
   * apps the search returned. Null when the project has no App Store id.
   */
  own: { rank: number | null; of: number } | null;
}

/** What the store and the web suggest alike for a term. */
export interface Sharing {
  /** Whether both suggest the term itself. */
  term: boolean;
  /** How many suggestions both surfaced. */
  count: number;
}

/** One term in one country, each column read from its source's latest run. */
export interface BoardRow extends Place {
  /** The term's position among the store's suggestions for it; null when not suggested. */
  store: Cell<number | null>;
  crowding: Cell<Crowding>;
  ranks: Cell<WhoRanks>;
  /** The same as `store`, from the web's suggestions. */
  web: Cell<number | null>;
  both: Cell<Sharing>;
}

/** How many apps "Who ranks" names. */
export const TOP = 3;

const NOT_RUN = { kind: "not run" } as const;

/** A cell from its run, read by `read`; "not run" without one. */
const cellOf = <O, T>(
  run: LatestRun<O> | undefined,
  read: (output: O) => T,
  now: number,
): Cell<T> =>
  run
    ? {
        kind: "run",
        run: { id: run.id, at: run.at },
        stale: ageOf(run, now) > ages.shown,
        value: read(run.output),
      }
    : NOT_RUN;

/**
 * Two runs read as one: linked to the second, and as old as the older, since
 * what they say together is no newer than that.
 */
const together = <A, B>(
  first: LatestRun<A> | undefined,
  second: LatestRun<B> | undefined,
): LatestRun<[A, B]> | undefined =>
  first &&
  second && {
    id: second.id,
    at: Date.parse(first.at) < Date.parse(second.at) ? first.at : second.at,
    output: [first.output, second.output],
  };

const whoRanks = (context: ProjectContext, output: SearchOutput): WhoRanks => {
  const competitors = new Set(context.competitors.map((c) => c.appStoreId));
  const own = context.appStoreId;
  return {
    top: output.apps.slice(0, TOP).map((app) => ({
      rank: app.rank,
      appId: app.appId,
      name: app.name,
      competitor: competitors.has(String(app.appId)),
    })),
    own:
      own === undefined
        ? null
        : {
            rank: output.apps.find((app) => String(app.appId) === own)?.rank ?? null,
            of: output.apps.length,
          },
  };
};

const sharing = (term: string, [store, web]: [Suggestions, Suggestions]): Sharing => {
  const alike = shared(web, store);
  return { term: alike.includes(termKey(term)), count: alike.length };
};

/**
 * The board: one row for each of the project's terms in each of its
 * countries, term by term, each column read from its source's latest run in
 * that cell. Every reading is the tools' own analysis.
 */
export const boardRows = (
  context: ProjectContext,
  latest: Latest,
  now: number = Date.now(),
): BoardRow[] => {
  const index = indexed(latest);
  return placesOf(context).map((place) => {
    const key = placeKey(place);
    const store = index.store.get(key);
    const search = index.search.get(key);
    const web = index.web.get(key);
    return {
      ...place,
      store: cellOf(store, selfRank, now),
      crowding: cellOf(search, (output) => crowding(output), now),
      ranks: cellOf(search, (output) => whoRanks(context, output), now),
      web: cellOf(web, selfRank, now),
      both: cellOf(together(store, web), (outputs) => sharing(place.term, outputs), now),
    };
  });
};

/** A term the suggestion runs surfaced that is not yet one of the project's. */
export interface Candidate {
  /** 1-based, in the order below. */
  rank: number;
  term: string;
  /** How many of the project's latest suggestion runs surfaced it. */
  suggestedBy: number;
  /** Whether both the store and the web suggested it. */
  both: boolean;
}

/** The sources whose runs suggest terms. */
const suggesters = ["store", "web"] as const;

/**
 * The terms the project's latest suggestion runs surfaced that are not yet
 * among its terms: the ones both sources suggest first, then by how many runs
 * suggested each; ties keep the order first seen.
 */
export const candidates = (context: ProjectContext, latest: Latest): Candidate[] => {
  const index = indexed(latest);
  const known = new Set(context.terms.map(termKey));
  const seen = new Map<string, { suggestedBy: number; by: Set<string> }>();
  for (const source of suggesters) {
    for (const run of runsIn(context, index[source])) {
      for (const { term } of collect(run.output).filter((c) => !known.has(termKey(c.term)))) {
        const entry = seen.get(term) ?? { suggestedBy: 0, by: new Set<string>() };
        entry.suggestedBy += 1;
        entry.by.add(source);
        seen.set(term, entry);
      }
    }
  }
  return [...seen]
    .map(([term, entry]) => ({
      term,
      suggestedBy: entry.suggestedBy,
      both: entry.by.size === suggesters.length,
    }))
    .sort((a, b) => Number(b.both) - Number(a.both) || b.suggestedBy - a.suggestedBy)
    .map((candidate, index) => ({ rank: index + 1, ...candidate }));
};
