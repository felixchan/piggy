"use client";

import { cn } from "cn";
import * as React from "react";
import * as RechartsPrimitive from "recharts";
import type { NameType, Payload, ValueType } from "recharts/types/component/DefaultTooltipContent";

/**
 * shadcn's chart, on Recharts: a container that names each series' label
 * and colour, a tooltip and a legend in the theme's own look. Only line
 * charts are needed, so only their parts are passed on. A series' colour
 * is one of the token file's `--series-<n>`, never a raw colour; the
 * container sets it as `--color-<key>` for the lines to use.
 */

export type ChartConfig = Record<string, { label: React.ReactNode; color: string }>;

const ChartContext = React.createContext<{ config: ChartConfig } | null>(null);

const useChart = () => {
  const context = React.useContext(ChartContext);
  if (!context) throw new Error("useChart must be used within a <ChartContainer />");
  return context;
};

/** A safe CSS name for a series key: anything else becomes a dash. */
const cssName = (key: string) => key.replace(/[^a-zA-Z0-9_-]/g, "-");

/** Each series' colour as `--color-<key>`, scoped to this one chart. */
function ChartStyle({ id, config }: { id: string; config: ChartConfig }) {
  const lines = Object.entries(config).map(
    ([key, { color }]) => `  --color-${cssName(key)}: ${color};`,
  );
  if (lines.length === 0) return null;
  return (
    <style
      // biome-ignore lint/security/noDangerouslySetInnerHtml: shadcn's chart scopes its series colours this way; the values are the token file's variables.
      dangerouslySetInnerHTML={{ __html: `[data-chart="${id}"] {\n${lines.join("\n")}\n}` }}
    />
  );
}

function ChartContainer({
  id,
  className,
  children,
  config,
  ...props
}: React.ComponentProps<"div"> & {
  config: ChartConfig;
  children: React.ComponentProps<typeof RechartsPrimitive.ResponsiveContainer>["children"];
}) {
  const uniqueId = React.useId();
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, "")}`;
  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={cn(
          "flex justify-center text-xs",
          "[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground",
          "[&_.recharts-cartesian-grid_line]:stroke-border/60",
          "[&_.recharts-curve.recharts-tooltip-cursor]:stroke-border",
          "[&_.recharts-dot]:stroke-transparent [&_.recharts-layer]:outline-hidden",
          "[&_.recharts-surface]:outline-hidden",
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer>{children}</RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  );
}

const ChartTooltip = RechartsPrimitive.Tooltip;

/** The config entry a tooltip's or a legend's item belongs to, by its data key. */
const entryOf = (config: ChartConfig, key: unknown) =>
  typeof key === "string" ? config[key] : undefined;

function ChartTooltipContent({
  active,
  payload,
  label,
  className,
  labelFormatter,
  valueFormatter = (value) => String(value),
}: React.ComponentProps<"div"> & {
  active?: boolean;
  payload?: ReadonlyArray<Payload<ValueType, NameType>>;
  label?: React.ReactNode;
  labelFormatter?: (label: React.ReactNode) => React.ReactNode;
  valueFormatter?: (value: ValueType) => React.ReactNode;
}) {
  const { config } = useChart();
  if (!active || !payload?.length) return null;
  return (
    <div
      className={cn(
        "grid min-w-32 items-start gap-1.5 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl",
        className,
      )}
    >
      <div className="font-medium">{labelFormatter ? labelFormatter(label) : label}</div>
      <div className="grid gap-1.5">
        {payload.map((item) => {
          const entry = entryOf(config, item.dataKey);
          return (
            <div key={String(item.dataKey)} className="flex w-full items-center gap-2">
              <span
                className="size-2.5 shrink-0 rounded-[2px] bg-(--color-bg)"
                style={{ "--color-bg": item.color } as React.CSSProperties}
              />
              <span className="flex-1 text-muted-foreground">{entry?.label ?? item.name}</span>
              {item.value !== undefined && (
                <span className="font-mono font-medium text-foreground tabular-nums">
                  {valueFormatter(item.value)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const ChartLegend = RechartsPrimitive.Legend;

/** The legend beneath the chart: it wraps on a narrow screen, so the chart keeps its height. */
function ChartLegendContent({
  className,
  payload,
}: React.ComponentProps<"div"> & {
  payload?: ReadonlyArray<RechartsPrimitive.LegendPayload>;
}) {
  const { config } = useChart();
  if (!payload?.length) return null;
  return (
    <div
      className={cn("flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-3", className)}
    >
      {payload.map((item) => {
        const entry = entryOf(config, item.dataKey);
        return (
          <div key={String(item.dataKey)} className="flex items-center gap-1.5">
            <span
              className="size-2 shrink-0 rounded-[2px] bg-(--color-bg)"
              style={{ "--color-bg": item.color } as React.CSSProperties}
            />
            <span>{entry?.label ?? item.value}</span>
          </div>
        );
      })}
    </div>
  );
}

/** The parts of a line chart and the marks on it, and nothing else. */
const { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } = RechartsPrimitive;

export {
  CartesianGrid,
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartStyle,
  ChartTooltip,
  ChartTooltipContent,
  Line,
  LineChart,
  ReferenceLine,
  XAxis,
  YAxis,
};
