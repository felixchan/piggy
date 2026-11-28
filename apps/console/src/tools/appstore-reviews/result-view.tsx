import {
  type Band,
  complaints,
  mergeReviews,
  RATING_BANDS,
  type Review,
  type ReviewsOutput,
  type WordCount,
  wishes,
  words,
} from "@piggy/tool-appstore-reviews";
import { Badge } from "@piggy/ui/components/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import type { ReactNode } from "react";
import { counted, day } from "../../lib/format.ts";
import type { ResultViewProps } from "../view.tsx";

/** What this tool reads and cannot see, said once on every result. */
const SOURCE =
  "These are the reviews the App Store's own web page shows in this country, about ten at a time and not always the newest. Who wrote them is not kept.";

/** How many repeated words each band shows. */
const WORDS_SHOWN = 30;

const bandLabel = (band: Band) => {
  const stars = RATING_BANDS[band];
  return `${stars[0]}–${stars[stars.length - 1]} stars`;
};

function Stars({ rating }: { rating: number }) {
  return (
    <span className="font-mono text-muted-foreground">
      <span aria-hidden="true">
        {"★".repeat(rating)}
        {"☆".repeat(5 - rating)}
      </span>
      <span className="sr-only">{rating} of 5 stars</span>
    </span>
  );
}

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-medium">{title}</h3>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
      {children}
    </div>
  );
}

function ReviewItem({ review, complaint }: { review: Review; complaint: boolean }) {
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars rating={review.rating} />
        <span className="font-medium">{review.title}</span>
        {complaint && <Badge variant="secondary">Complaint</Badge>}
        <span className="text-xs text-muted-foreground">{day(review.date)}</span>
      </div>
      <p className="text-sm whitespace-pre-line text-muted-foreground">{review.body}</p>
    </li>
  );
}

function Merged({ reviews, runs }: { reviews: Review[]; runs: number }) {
  return (
    <Part
      title="Across every run"
      note={`${counted(reviews.length, "distinct review", "distinct reviews")} across ${counted(runs, "run", "runs")}: ${counted(complaints(reviews).length, "complaint", "complaints")}, ${counted(wishes(reviews).length, "wish", "wishes")}.`}
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-24">Stars</TableHead>
            <TableHead>Review</TableHead>
            <TableHead className="text-right">Written</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {reviews.map((review) => (
            <TableRow key={review.id}>
              <TableCell>
                <Stars rating={review.rating} />
              </TableCell>
              <TableCell className="font-medium whitespace-normal">{review.title}</TableCell>
              <TableCell className="text-right text-muted-foreground">{day(review.date)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Part>
  );
}

function Words({ band, counts }: { band: Band; counts: WordCount[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-sm text-muted-foreground">In {bandLabel(band)}</h4>
      {counts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No word comes up in two of them.</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5">
          {counts.slice(0, WORDS_SHOWN).map(({ word, reviews }) => (
            <li key={word}>
              <Badge variant="outline">
                {word} <span className="text-muted-foreground tabular-nums">{reviews}</span>
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ResultView({ output, history }: ResultViewProps<ReviewsOutput>) {
  // The record so far: every run's reviews, or this run's until the rest have loaded.
  const merged = mergeReviews(history ?? [output]);
  const complaintIds = new Set(complaints(output.reviews).map((review) => review.id));
  const wished = wishes(merged);
  const repeated = words(merged);

  return (
    <div className="flex flex-col gap-6">
      <Part title={`This run: ${counted(output.reviews.length, "review", "reviews")}`}>
        {output.reviews.length === 0 ? (
          <p className="text-sm text-muted-foreground">The page showed no reviews.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {output.reviews.map((review) => (
              <ReviewItem key={review.id} review={review} complaint={complaintIds.has(review.id)} />
            ))}
          </ul>
        )}
      </Part>
      {history && <Merged reviews={merged} runs={history.length} />}
      <Part
        title="Wishes"
        note="Sentences that say what a reviewer wants or misses, from every run's reviews."
      >
        {wished.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sentence wishes for anything.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {wished.map(({ sentence, review }) => (
              <li key={`${review.id}:${sentence}`} className="flex flex-col gap-1 border-l-2 pl-3">
                <p className="text-sm">“{sentence}”</p>
                <p className="text-xs text-muted-foreground">
                  <Stars rating={review.rating} /> {review.title} · {day(review.date)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Part>
      <Part title="Repeated words" note="Counted by the reviews that use them.">
        <div className="grid gap-4 sm:grid-cols-2">
          {(Object.keys(repeated) as Band[]).map((band) => (
            <Words key={band} band={band} counts={repeated[band]} />
          ))}
        </div>
      </Part>
      <p className="text-xs text-muted-foreground">{SOURCE}</p>
    </div>
  );
}
