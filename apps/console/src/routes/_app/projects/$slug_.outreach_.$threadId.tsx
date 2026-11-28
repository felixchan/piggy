import { creatorStages } from "@piggy/creators";
import { replyClasses } from "@piggy/outreach";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Page, Section } from "../../../components/page.tsx";
import type { ThreadPageInfo } from "../../../lib/api.ts";
import { when } from "../../../lib/format.ts";
import { authorLines, messageBadges, messageLabel, threadBadges } from "../../../lib/outreach.ts";
import { queries } from "../../../lib/queries.ts";

export const Route = createFileRoute("/_app/projects/$slug_/outreach_/$threadId")({
  component: ThreadPage,
});

/** When a message went or came, or when it will go. */
const timeOf = (message: ThreadPageInfo["messages"][number]) =>
  message.sentAt
    ? when(message.sentAt)
    : message.scheduledFor
      ? `goes ${when(message.scheduledFor)}`
      : when(message.createdAt);

/** One message: what it is, who wrote it, where it stands, and its whole text as it went. */
function Message({ message }: { message: ThreadPageInfo["messages"][number] }) {
  const badge = messageBadges[message.status];
  return (
    <li
      aria-label={`${messageLabel(message.direction, message.kind)}, ${message.status}`}
      className="flex flex-col gap-2 p-3 text-sm"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium">{messageLabel(message.direction, message.kind)}</span>
        <Badge variant={badge.variant}>{badge.label}</Badge>
        {message.class && <Badge variant="outline">{replyClasses[message.class].title}</Badge>}
        <span className="text-muted-foreground">
          {authorLines[message.author]}, {timeOf(message)}
        </span>
      </div>
      <p className="font-medium">{message.subject}</p>
      <p className="whitespace-pre-wrap break-words text-muted-foreground">{message.body}</p>
      {message.error && <p className="text-destructive">{message.error}</p>}
    </li>
  );
}

/** A thread with a creator: its messages in order, Piggy's as they went and theirs as they came. */
function ThreadPage() {
  const { slug, threadId } = Route.useParams();
  const { data: page } = useQuery(queries.thread(slug, threadId));
  if (!page) return <Page title="Thread">{<Skeleton className="h-40" />}</Page>;
  const { thread, creator, messages } = page;
  const badge = threadBadges[thread.status];
  return (
    <Page
      title={thread.subject}
      description={
        <span className="flex flex-wrap items-center gap-2">
          <Badge variant={badge.variant}>{badge.label}</Badge>
          {creator && (
            <span>
              With{" "}
              <Link
                to="/projects/$slug/creators/$id"
                params={{ slug, id: creator.id }}
                className="underline underline-offset-2"
              >
                {creator.name}
              </Link>
              , {creatorStages[creator.stage].title}, {creator.country.toUpperCase()}
            </span>
          )}
        </span>
      }
      actions={
        <Button variant="outline" render={<Link to="/projects/$slug/outreach" params={{ slug }} />}>
          Outreach
        </Button>
      }
    >
      <Section title={`Messages · ${messages.length}`}>
        <ol aria-label="Messages" className="divide-y rounded-lg border">
          {messages.map((message) => (
            <Message key={message.id} message={message} />
          ))}
        </ol>
      </Section>
    </Page>
  );
}
