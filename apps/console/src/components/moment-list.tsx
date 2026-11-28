import { type Day, monthOf } from "@piggy/core";
import { type Gathered, isDue, type MomentKind } from "@piggy/tool-moments";
import { Badge } from "@piggy/ui/components/badge";
import type { ComponentProps } from "react";
import { monthTitle, shortDay } from "../lib/format.ts";

/** What each kind is called, on its badge and in a filter. */
export const kindLabels: Record<MomentKind, string> = {
  holiday: "Holiday",
  awareness: "Awareness",
  sky: "Sky",
  project: "Own date",
};

/** Each kind's badge look: a project's own dates stand out. */
const kindVariants: Record<MomentKind, ComponentProps<typeof Badge>["variant"]> = {
  holiday: "secondary",
  awareness: "outline",
  sky: "outline",
  project: "default",
};

/** "Sun, Nov 15", or "Sun, Nov 15 – Sun, Nov 22" for a week or a month. */
const daysOf = (moment: Gathered) =>
  moment.until ? `${shortDay(moment.date)} – ${shortDay(moment.until)}` : shortDay(moment.date);

/** Moments in order, each month under its own title. */
const byMonth = (moments: readonly Gathered[]) => {
  const months = new Map<Day, Gathered[]>();
  for (const moment of moments) {
    const month = monthOf(moment.date);
    months.set(month, [...(months.get(month) ?? []), moment]);
  }
  return [...months];
};

function MomentRow({ moment, today }: { moment: Gathered; today: Day | undefined }) {
  return (
    <li
      aria-label={moment.name}
      className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-start sm:gap-4"
    >
      <span className="text-muted-foreground tabular-nums sm:w-56 sm:shrink-0">
        {daysOf(moment)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          {moment.source ? (
            <a
              href={moment.source}
              target="_blank"
              rel="noreferrer"
              className="font-medium hover:underline"
            >
              {moment.name}
            </a>
          ) : (
            <span className="font-medium">{moment.name}</span>
          )}
          <Badge variant={kindVariants[moment.kind]}>{kindLabels[moment.kind]}</Badge>
          <span className="font-mono text-xs text-muted-foreground">
            {moment.countries.join(" · ")}
          </span>
        </span>
        {moment.note && <span className="text-muted-foreground">{moment.note}</span>}
      </div>
      <span className="flex items-center gap-2 sm:justify-end">
        <span className="tabular-nums">Post by {shortDay(moment.postBy)}</span>
        {today !== undefined && isDue(moment, today) && <Badge variant="destructive">Due</Badge>}
      </span>
    </li>
  );
}

/**
 * Moments grouped by month: each with its days, its kind, its countries and
 * the day its post should be ready. Given `today`, a post due within a week
 * is marked.
 */
export function MomentList({
  moments,
  today,
  empty,
}: {
  moments: readonly Gathered[];
  today?: Day;
  empty: string;
}) {
  if (moments.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="flex flex-col gap-4">
      {byMonth(moments).map(([month, inMonth]) => (
        <section key={month} aria-label={monthTitle(month)} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{monthTitle(month)}</h3>
          <ul className="divide-y rounded-lg border">
            {inMonth.map((moment) => (
              <MomentRow
                key={[moment.kind, moment.date, moment.until, moment.name].join("|")}
                moment={moment}
                today={today}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
