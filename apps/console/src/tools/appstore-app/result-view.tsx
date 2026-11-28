import { storefrontName } from "@piggy/core";
import { type AppListing, type AppOutput, type Growth, growth } from "@piggy/tool-appstore-app";
import { Avatar, AvatarFallback, AvatarImage } from "@piggy/ui/components/avatar";
import type { ReactNode } from "react";
import { day, megabytes, number, price, signed } from "../../lib/format.ts";
import type { ResultViewProps } from "../view.tsx";

/** What this tool cannot see, said once on every result. */
const LIMITS =
  "Ratings are counted per storefront. Apple's lookup api returns no subtitle, no in-app purchases and no reviews.";

/** The listing's facts, in the order they are shown; null is shown as a dash. */
const facts = (app: AppListing): [string, string | null][] => [
  ["Rating", app.rating === null ? null : app.rating.toFixed(2)],
  ["Ratings", number(app.ratingCount)],
  ["On this version", number(app.ratingCountCurrentVersion)],
  ["Version", app.version],
  ["Updated", day(app.updatedAt)],
  ["Released", day(app.releaseDate)],
  ["Size", app.fileSizeBytes === null ? null : megabytes(app.fileSizeBytes)],
  ["Requires", app.minimumOsVersion === null ? null : `iOS ${app.minimumOsVersion}`],
  ["Age rating", app.contentRating],
  ["Languages", app.languages.length === 0 ? null : app.languages.join(" ")],
];

const growthLine = (g: Growth, since: string): string => {
  const parts = [
    g.ratingCount === 0 ? "no new ratings" : `${signed(g.ratingCount)} ratings`,
    g.rating === null
      ? "no rating to compare"
      : g.rating === 0
        ? "the same rating"
        : `rating ${signed(g.rating, 2)}`,
    g.version
      ? `a new version, ${g.version.from} to ${g.version.to}, ${g.daysBetweenUpdates} days after the one before`
      : "the same version",
  ];
  return `Since ${since}: ${parts.join(", ")}.`;
};

function Header({ app }: { app: AppListing }) {
  return (
    <div className="flex items-start gap-4">
      <Avatar className="size-16 rounded-2xl after:rounded-2xl">
        <AvatarImage src={app.iconUrl} alt="" className="rounded-2xl" />
        <AvatarFallback className="rounded-2xl">{app.name.slice(0, 1)}</AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col gap-0.5">
        <a
          href={app.url}
          target="_blank"
          rel="noreferrer"
          className="text-lg font-semibold hover:underline"
        >
          {app.name}
        </a>
        <p className="text-sm text-muted-foreground">{app.seller}</p>
        <p className="text-sm text-muted-foreground">
          {app.genre} · {price(app.price, app.currency)}
        </p>
      </div>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </div>
  );
}

export function ResultView({ output, previous }: ResultViewProps<AppOutput>) {
  const { app } = output;
  if (!app) {
    return (
      <p className="text-sm">
        Apple's lookup has no app {output.appId} in {storefrontName(output.country)}.
      </p>
    );
  }
  const moved = previous ? growth(previous, output) : null;

  return (
    <div className="flex flex-col gap-6">
      <Header app={app} />
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-5">
        {facts(app).map(([label, value]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words tabular-nums">{value ?? "–"}</dd>
          </div>
        ))}
      </dl>
      {previous && moved && (
        <p className="text-sm font-medium">{growthLine(moved, day(previous.fetchedAt))}</p>
      )}
      {app.releaseNotes && (
        <Part title={`What's new in ${app.version}`}>
          <p className="text-sm whitespace-pre-line">{app.releaseNotes}</p>
        </Part>
      )}
      {app.screenshotUrls.length > 0 && (
        <Part title="Screenshots">
          <div className="flex gap-3 overflow-x-auto pb-2">
            {app.screenshotUrls.map((url) => (
              <img
                key={url}
                src={url}
                alt=""
                loading="lazy"
                className="h-72 w-auto shrink-0 rounded-lg border"
              />
            ))}
          </div>
        </Part>
      )}
      <details>
        <summary className="cursor-pointer text-sm font-medium">Description</summary>
        <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">{app.description}</p>
      </details>
      <p className="text-xs text-muted-foreground">{LIMITS}</p>
    </div>
  );
}
