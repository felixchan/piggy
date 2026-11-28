import { type Day, type Dimension, type MetricKey, metricOf, metrics } from "@piggy/core";
import {
  CartesianGrid,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "@piggy/ui/components/chart";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@piggy/ui/components/select";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { Choice } from "../components/choice.tsx";
import { Section } from "../components/page.tsx";
import type { ChangeInfo } from "../lib/api.ts";
import { marksOf } from "../lib/changes.ts";
import { dayLabel, dimensionTitles } from "../lib/format.ts";
import {
  addsUpCaption,
  chartOf,
  type grains,
  metricGroups,
  TOP_LINES,
  valueIn,
} from "../lib/numbers.ts";
import { queries } from "../lib/queries.ts";
import { EmptyLine } from "./parts.tsx";

const NOT_SPLIT = "none";

/**
 * A change's mark at the top of its line: a dot that names the changes on
 * that day, or that week or month, on hover.
 */
function ChangeMark({ viewBox, titles }: { viewBox?: { x?: number; y?: number }; titles: string }) {
  if (viewBox?.x === undefined) return null;
  return (
    <g>
      <title>{titles}</title>
      <circle cx={viewBox.x} cy={(viewBox.y ?? 0) + 4} r={8} className="fill-transparent" />
      <circle cx={viewBox.x} cy={(viewBox.y ?? 0) + 4} r={4} className="fill-muted-foreground" />
    </g>
  );
}

/** The metric picker: every metric of the registry, under its source. */
function MetricPicker({
  value,
  onChange,
}: {
  value: MetricKey;
  onChange: (metric: MetricKey) => void;
}) {
  const items = metricGroups.flatMap((group) =>
    group.metrics.map((key) => ({ value: key, label: metrics[key].title })),
  );
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next as MetricKey);
      }}
    >
      <SelectTrigger aria-label="Metric" className="min-w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {metricGroups.map((group) => (
          <SelectGroup key={group.prefix}>
            <SelectLabel>{group.title}</SelectLabel>
            {group.metrics.map((key) => (
              <SelectItem key={key} value={key}>
                {metrics[key].title}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Any metric over the window, by the page's grain, split by one of its
 * dimensions into its five largest lines and "other". The caption says how
 * a period is made from its days, as the api makes it.
 */
export function OverTimeSection({
  slug,
  window,
  grain,
  metric,
  by,
  changes,
  onMetric,
  onBy,
  waiting,
  currency,
}: {
  slug: string;
  /** The project's currency: a money metric's values are in it. */
  currency: string;
  /** The sources, by title, that would fill the chart when none has imported yet. */
  waiting: readonly string[];
  window: { from: Day; until: Day };
  grain: (typeof grains)[number];
  metric: MetricKey;
  by: Dimension | null;
  /** The changes to mark on their days; none when the switch hides them. */
  changes: readonly Pick<ChangeInfo, "day" | "title">[];
  onMetric: (metric: MetricKey) => void;
  onBy: (by: Dimension | null) => void;
}) {
  const row = metricOf(metric);
  const split = by !== null && row.dims.includes(by) ? by : null;
  const { data: series } = useQuery({
    ...queries.series(slug, {
      ...window,
      metric,
      grain,
      ...(split ? { by: split, top: String(TOP_LINES) } : {}),
    }),
    enabled: waiting.length === 0,
  });
  const splitOptions = [
    { value: NOT_SPLIT, label: "Not split" },
    ...row.dims.map((dim) => ({ value: dim, label: `By ${dimensionTitles[dim].toLowerCase()}` })),
  ];
  const format = (value: number) => valueIn[row.unit](value, currency);
  const chart = series ? chartOf(series) : null;
  const marks = chart
    ? marksOf(
        changes,
        grain,
        chart.rows.map((row) => String(row.period) as Day),
      )
    : [];

  if (waiting.length > 0) {
    return (
      <Section title="Over time">
        <EmptyLine slug={slug} what="the lines over time" titles={waiting} />
      </Section>
    );
  }
  return (
    <Section
      title="Over time"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <MetricPicker value={metric} onChange={onMetric} />
          <Choice
            label="Split"
            value={split ?? NOT_SPLIT}
            options={splitOptions}
            onChange={(next) => onBy(next === NOT_SPLIT ? null : (next as Dimension))}
          />
        </div>
      }
    >
      {!chart ? (
        <Skeleton className="h-64" />
      ) : chart.rows.length === 0 ? (
        <p className="flex h-24 items-center text-sm text-muted-foreground">
          The ledger has no {row.title.toLowerCase()} in the window.
        </p>
      ) : (
        <ChartContainer config={chart.config} className="h-64 w-full" aria-label="Over time">
          <LineChart data={chart.rows} margin={{ left: 4, right: 12, top: 8 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="period"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              minTickGap={24}
              tickFormatter={(period: Day) => dayLabel(period)}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(value: number) => format(value)}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(label) => dayLabel(String(label) as Day)}
                  valueFormatter={(value) => format(Number(value))}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            {marks.map((mark) => (
              <ReferenceLine
                key={mark.period}
                x={mark.period}
                className="stroke-muted-foreground"
                strokeDasharray="3 3"
                ifOverflow="hidden"
                label={<ChangeMark titles={mark.titles} />}
              />
            ))}
            {Object.keys(chart.config).map((key) => (
              <Line
                key={key}
                dataKey={key}
                type="monotone"
                stroke={`var(--color-${key})`}
                strokeWidth={key === "other" ? 1.5 : 2}
                strokeDasharray={key === "other" ? "4 3" : undefined}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ChartContainer>
      )}
      <p className="text-xs text-muted-foreground">
        {row.description ? `${row.description} ` : ""}
        {addsUpCaption(row.addsUp, grain)}
        {split && ` The ${TOP_LINES} largest lines are drawn; the rest are one line, other.`}
        {marks.length > 0 && " A dot marks a change: hover it for what changed."}
      </p>
    </Section>
  );
}
