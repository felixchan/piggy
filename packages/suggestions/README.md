# @piggy/suggestions

The shape of a suggestions tool's output, and its analysis. A suggestions
tool reads what a service suggests as people type a term: the App Store's
autocomplete (`appstore-suggestions`) and Google's (`web-suggestions`).
Each imports this package rather than holding its own copy.

- `Suggestions`: `term`, `country`, `fetchedAt`, and `queries[]`, each
  `{ query, suggestions: [{ position, term }] }`, the term's own query
  first.
- `SuggestionTerm`: a term as asked: trimmed, lower-cased, 1–100
  characters.
- `queriesFor(term, expand)`: the term alone, or the 27 below.
- `askEach(queries, suggest)`: asks each query in turn, one at a time so
  the gentle fetch paces them, and positions each answer from 1.
- `expandQueries(term)`: the term, then `term + " " + letter` for a to z;
  27 queries, for the long tail.
- `ownSuggestions(output)`: the term's own query's suggestions.
- `collect(output)`: the distinct suggestions, ranked by how many queries
  surfaced each, then by best position.
- `selfRank(output)`: the term's position among its own suggestions, or
  null.
- `compare(previous, current)`: each own suggestion's move, through core's
  `rankMoves`.
- `shared(one, other)`: the distinct suggestions both runs surfaced, in the
  first's order: what two sources suggest alike.

It is pure: no I/O, so the worker and the console both read it.
