import { type LinkChannel, linkChannelKeys, linkChannels } from "@piggy/links";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import { Field, FieldError, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { z } from "zod";
import { Choice } from "../../../components/choice.tsx";
import { CopyButton } from "../../../components/copy-button.tsx";
import { Page, Section } from "../../../components/page.tsx";
import { QrCode } from "../../../components/qr-code.tsx";
import { api, issuesAt, issuesOf, type LinkCount, type LinkInfo, read } from "../../../lib/api.ts";
import { known, rate } from "../../../lib/format.ts";
import {
  linkRangeOptions,
  linkRanges,
  missingLines,
  thresholdLine,
  tokenAnchor,
  windowOf,
} from "../../../lib/links.ts";
import { queries } from "../../../lib/queries.ts";

/** The range the counts are read over lives in the URL: the last 28 days unless chosen. */
const LinksSearch = z.object({ days: z.enum(linkRanges).optional().catch(undefined) });

export const Route = createFileRoute("/_app/projects/$slug_/links")({
  validateSearch: LinksSearch,
  component: Links,
});

const channelOptions = linkChannelKeys.map((channel) => ({
  value: channel,
  label: linkChannels[channel].title,
}));

/** New link: where it goes and what it is called. The token is made from both. */
function NewLinkForm({ slug }: { slug: string }) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState<LinkChannel>("city-page");
  const [name, setName] = useState("");
  const add = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].links.$post({ param: { slug }, json: { channel, name } })),
    onSuccess: async () => {
      setName("");
      await queryClient.invalidateQueries({ queryKey: queries.links(slug).queryKey });
    },
  });
  const issues = issuesAt(issuesOf(add.error), "name");
  return (
    <form
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        add.mutate();
      }}
    >
      <Field className="sm:max-w-44">
        <FieldLabel htmlFor="new-link-channel">Channel</FieldLabel>
        <Choice
          id="new-link-channel"
          label="Channel"
          value={channel}
          options={channelOptions}
          onChange={setChannel}
        />
      </Field>
      <Field data-invalid={issues.length > 0} className="sm:max-w-72">
        <FieldLabel htmlFor="new-link-name">Name</FieldLabel>
        <Input
          id="new-link-name"
          value={name}
          placeholder="Sydney"
          aria-invalid={issues.length > 0}
          onChange={(event) => setName(event.target.value)}
        />
        <FieldError errors={issues} />
      </Field>
      <Button type="submit" disabled={add.isPending || name.trim() === ""}>
        {add.isPending && <Spinner />}
        New link
      </Button>
    </form>
  );
}

/** One of a link's numbers, its name above it. */
function Count({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * One link: its name, channel and token; its URL with a copy button; its
 * numbers over the range; and its QR code once the URL is whole. It stacks
 * on a phone.
 */
function LinkRow({
  slug,
  link,
  count,
  whole,
}: {
  slug: string;
  link: LinkInfo;
  count: LinkCount | undefined;
  whole: boolean;
}) {
  const queryClient = useQueryClient();
  const archive = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].links[":id"].$delete({ param: { slug, id: link.id } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queries.links(slug).queryKey }),
  });
  return (
    <li
      id={tokenAnchor.links(link.campaign)}
      aria-label={link.name}
      className="flex scroll-mt-4 flex-col gap-3 p-3 text-sm md:flex-row md:gap-4"
    >
      <div className="flex min-w-0 flex-col gap-1 md:w-1/4">
        <p className="font-medium">{link.name}</p>
        <span className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{linkChannels[link.channel].title}</Badge>
          <code className="font-mono text-xs">{link.campaign}</code>
        </span>
        {link.note && <p className="text-muted-foreground">{link.note}</p>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <code className="break-all font-mono text-xs text-muted-foreground">{link.url}</code>
        <CopyButton text={link.url} name={`Copy the link for ${link.name}`} />
      </div>
      <div className="flex flex-col gap-2 md:w-64">
        <dl className="grid grid-cols-3 gap-3">
          <Count label="Page views" value={known(count?.pageViews ?? null)} />
          <Count label="First-time downloads" value={known(count?.firstTimeDownloads ?? null)} />
          <Count label="Rate" value={rate(count?.rate ?? null)} />
        </dl>
        <Link
          to="/projects/$slug/numbers"
          params={{ slug }}
          hash={tokenAnchor.numbers(link.campaign)}
          className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          In Numbers' campaigns
        </Link>
      </div>
      <div className="flex items-start gap-3 md:flex-col md:items-end">
        {whole ? (
          <QrCode text={link.url} label={`QR code for ${link.name}`} className="size-24" />
        ) : (
          <p className="w-24 text-xs text-muted-foreground">
            The QR code waits for the whole link.
          </p>
        )}
        <Button
          variant="ghost"
          size="sm"
          disabled={archive.isPending}
          onClick={() => {
            if (
              window.confirm(`Archive the link "${link.name}"? Its token is never given again.`)
            ) {
              archive.mutate();
            }
          }}
        >
          Archive
        </Button>
      </div>
    </li>
  );
}

function Links() {
  const { slug } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const days = search.days ?? "28";
  const range = windowOf(days);
  const { data: project } = useQuery(queries.project(slug));
  const { data: page } = useQuery(queries.links(slug));
  const { data: counts } = useQuery(queries.linkCounts(slug, range));

  if (!project || !page) return <Page title="Links">{<Skeleton className="h-40" />}</Page>;
  const byCampaign = new Map(counts?.map((count) => [count.campaign, count]));

  return (
    <Page
      title={
        <span className="flex items-center gap-2">
          <ProjectDot hue={project.hue} className="size-3" />
          {project.name} · Links
        </span>
      }
      description="Each place that points to the App Store gets its own tagged link. App Store Connect counts page views and first-time downloads by its tag from the first day."
      actions={
        <Choice
          label="Range"
          value={days}
          options={linkRangeOptions}
          onChange={(next) => navigate({ search: (prev) => ({ ...prev, days: next }) })}
        />
      }
    >
      {page.missing.length > 0 && (
        <div className="flex flex-col gap-1 text-sm text-muted-foreground">
          {page.missing.map((part) => (
            <p key={part}>{missingLines[part]}</p>
          ))}
        </div>
      )}
      <Section title="New link">
        <NewLinkForm slug={slug} />
      </Section>
      <Section title="Links">
        <p className="text-sm text-muted-foreground">{thresholdLine}</p>
        {page.links.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No links yet: make one for each place that points to the app.
          </p>
        ) : (
          <ul aria-label="Links" className="divide-y rounded-lg border">
            {page.links.map((link) => (
              <LinkRow
                key={link.id}
                slug={slug}
                link={link}
                count={byCampaign.get(link.campaign)}
                whole={page.missing.length === 0}
              />
            ))}
          </ul>
        )}
      </Section>
    </Page>
  );
}
