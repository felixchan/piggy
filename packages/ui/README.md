# @piggy/ui

The look. shadcn/ui components (style `base-nova`, on Base UI) owned here,
on Tailwind v4.

- `src/styles/tokens.css`: the one token file. shadcn's variables on `:root`
  and `.dark`, the `@theme inline` mapping, a neutral base, one accent
  (`--accent-hue`), the six project hues (`--project-<hue>`), and five
  series colours (`--series-1` … `--series-5`) for a chart's lines. The
  only place a colour is written.
- `src/styles/globals.css`: the console's one stylesheet: Tailwind,
  shadcn's base, Geist and Geist Mono from npm, and the tokens.
- `src/components/`: the kit, plus `theme.tsx` (light, dark or the
  system's, kept per browser) and `project-dot.tsx`.
- `src/components/chart.tsx`: shadcn's chart on Recharts (3.10.1, pinned):
  `ChartContainer` with a `ChartConfig` of each series' label and colour
  (a `var(--series-<n>)`), its tooltip and its legend, and the parts of a
  line chart, the only kind passed on, with `ReferenceLine` for a mark on
  a day. The legend wraps beneath the chart,
  so the chart keeps its height on a phone. It was written from shadcn's
  chart rather than fetched with the CLI, and its axis and grid selectors
  name Recharts' classes rather than its default stroke colours.

Add a component with the shadcn CLI, from this folder:
`pnpm shadcn add <name>`. Its CSS variables land in `tokens.css`.
