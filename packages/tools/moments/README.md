# @piggy/tool-moments

The days worth a post in one country, each with the day its post should be
ready. It reads nothing outside while it runs:

- **public holidays** from `date-holidays` (ISC, its data CC-BY-3.0), the
  whole country only, public holidays only, in English. A substitute day off
  is left out: the occasion is the holiday itself;
- **awareness days, weeks and months** from the table in `awareness.ts`;
- **the equinoxes and solstices** from `astronomy-engine` (MIT): each instant
  becomes a date in the country's main zone, and is named for the season it
  begins in the country's hemisphere (core's storefront table holds both).

The parts:

- `rules.ts`: when an awareness day falls, as data. A fixed date, the nth
  weekday of a month, a weekday before one of the country's holidays (Don't
  Fry Day is the Friday before Memorial Day), a whole month, or a week of
  some days from a day one of the others names.
- `awareness.ts`: the table, one row a day. Each row is checked against its
  organisation's own page before it is added, and the check is noted on it.
  Adding a day is one row.
- `leads.ts`: how far ahead each post is due, by span and kind.
- `calendar(input)`: one country's moments over a window. A moment is in the
  window when any of its days is, so a month under way still counts. `tags`
  keeps the moments about those subjects; a holiday is about none, and is
  always kept. `projectCalendar` adds a project's countries and its own dates
  (the `moment` table).
- `moment.ts`: one of a project's own dates, added by hand (`NewMoment`,
  the api's body), with its lead up to `MOMENT_LEAD_MAX` days.
- `page.ts`: what a page does with moments once read: `windowOf`, `gather`
  (the same occasion in several countries shown once), `filterMoments`,
  `isDue`.
- `icsOf`: an iCalendar file of moments, each as an all-day event and its
  "post by" as another.
- No watch inputs and no recordings: it is arithmetic, like the keyword field.

**Two faces.** `@piggy/tool-moments` is light: the tool, its schemas, the
tables, `page.ts` and the .ics, and neither library. The console binds its
view to the tool, so it bundles this face only. The reading,
`@piggy/tool-moments/calendar`, loads both libraries (about 1.4 MB built):
the api imports it, and the tool's `run` loads it when it runs.

What it cannot know: a date an organisation moves from year to year is only
as right as its rule, and a page that gives one year's dates is read as the
rule that makes them.
