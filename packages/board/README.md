# @piggy/board

The term board: each of a project's terms, in each of its countries, read
from the tools' latest runs. It is not a tool. It reads nothing outside;
it puts the tools' own analysis side by side.

- `sources`: the tools it reads, one per source: the store's suggestions
  (`store`), the store's search (`search`) and Google's suggestions
  (`web`). A cell is one term in one country; a search's `limit` and a
  suggestion's `expand` are not part of it.
- `readLatest(found)`: the runs `@piggy/db`'s `latestPerCell` found, each
  output read by its own tool's schema. `readAsks(found)`: the cells
  already being asked.
- `boardRows(context, latest, now)`: one row per term × country. Each cell
  is "not run", or its value with its run's id and time, stale after
  `ages.shown` (7 days):
  - **Store suggests** and **Web asks**: `selfRank` from
    `@piggy/suggestions`;
  - **Crowding**: the search tool's `crowding`;
  - **Who ranks**: the search's top three, the project's competitors
    marked, and the project's own app's rank (or "not in the top N") when
    it has an App Store id;
  - **Both**: whether the two suggestion runs share the term, through
    `@piggy/suggestions`'s `shared`.
- `candidates(context, latest)`: the terms the latest suggestion runs
  surfaced (`collect`) that are not yet the project's, the ones both
  sources suggest first, then by how many runs suggested each.
- `planRefresh(context, latest, asking, now)`: each source in each cell
  with no run, or one older than `ages.refreshed` (a day), and not already
  queued or running. `estimate(asks)`: how many runs, and about how many
  minutes at the gentle fetch's pace for each source's host
  (`@piggy/fetch`'s `rates`).

It is pure: no I/O. The api reads the runs and calls it; the console
draws what it returns.
