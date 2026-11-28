import type { FormField, ProjectContext } from "@piggy/core";
import { Badge } from "@piggy/ui/components/badge";
import { Button } from "@piggy/ui/components/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@piggy/ui/components/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Skeleton } from "@piggy/ui/components/skeleton";
import { Spinner } from "@piggy/ui/components/spinner";
import { Textarea } from "@piggy/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ConnectionInfo, type Issue, issuesAt, issuesOf, read } from "../lib/api.ts";
import { differences, draftOf, lastCheck, saveBody, stateOf } from "../lib/connections.ts";
import { queries } from "../lib/queries.ts";
import { ConnectionStatus } from "./connection-status.tsx";
import { CopyButton } from "./copy-button.tsx";
import { Section } from "./page.tsx";

/** One text field of a connector's form: a line, or a textarea for a key file. */
function TextField({
  id,
  field,
  value,
  issues,
  secret,
  saved,
  onChange,
}: {
  id: string;
  field: FormField;
  value: string;
  issues: Issue[];
  /** A secret is write-only: typed, never shown back. */
  secret: boolean;
  /** For a secret: whether this field is known to be stored. */
  saved: boolean;
  onChange: (value: string) => void;
}) {
  const invalid = issues.length > 0;
  const placeholder = secret && saved ? "Saved. Paste a new one to replace it." : field.placeholder;
  const control = {
    id,
    value,
    placeholder,
    "aria-invalid": invalid,
    autoComplete: "off",
    spellCheck: false,
  };
  return (
    <Field data-invalid={invalid}>
      <FieldLabel htmlFor={id}>
        {field.title}
        {field.optional && <span className="font-normal text-muted-foreground">optional</span>}
        {secret && saved && <Badge variant="secondary">Saved</Badge>}
      </FieldLabel>
      {field.multiline ? (
        <Textarea
          {...control}
          rows={4}
          className="font-mono text-xs"
          onChange={(event) => onChange(event.target.value)}
        />
      ) : (
        <Input
          {...control}
          type={secret ? "password" : "text"}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {field.description && <FieldDescription>{field.description}</FieldDescription>}
      <FieldError errors={issues} />
    </Field>
  );
}

/** Some of the connector's steps, collapsed under what they are for. */
function Help({ title, steps }: { title: string; steps: ConnectionInfo["help"] }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">{title}</summary>
      <ol className="mt-2 flex list-decimal flex-col gap-2 pl-5 text-muted-foreground">
        {steps.map((step) => (
          <li key={step.text}>
            {step.text}
            {step.url && (
              <>
                {" "}
                <a
                  href={step.url}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all text-foreground underline underline-offset-4"
                >
                  {step.url}
                </a>
              </>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

type WebhookInfo = NonNullable<ConnectionInfo["webhook"]>;

/**
 * Where a connection's service can send its events itself: the address it
 * would send to, the header Piggy makes for it (shown once, when made),
 * and how to switch it on. It needs a public address, and says so.
 */
function Webhook({
  slug,
  connection,
  webhook,
}: {
  slug: string;
  connection: ConnectionInfo;
  webhook: WebhookInfo;
}) {
  const queryClient = useQueryClient();
  const make = useMutation({
    mutationFn: () =>
      read(
        api.projects[":slug"].connections[":kind"].webhook.$post({
          param: { slug, kind: connection.kind },
        }),
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["connections"] }),
  });
  const reachable = webhook.url !== null;
  const shown = make.data?.authorization;

  return (
    <section
      aria-label={`${connection.title} webhook`}
      className="flex flex-col gap-3 rounded-lg border p-3 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-medium">Webhook</h3>
        <Badge variant={reachable ? "secondary" : "outline"}>
          {reachable ? "Ready to switch on" : "Needs a public address"}
        </Badge>
      </div>
      <p className="text-muted-foreground">
        {reachable
          ? `${connection.title} can send each event as it happens, to the address below.`
          : `${connection.title} can send each event as it happens, but it needs a public address to reach, and Piggy has none yet. Until then, the daily import reads the events.`}
      </p>
      <div className="flex flex-col gap-1">
        <span className="font-medium">URL</span>
        <span className="flex flex-wrap items-center gap-2">
          <code className="break-all font-mono text-xs">
            {webhook.url ?? `https://<public address>${webhook.path}`}
          </code>
          {webhook.url && <CopyButton text={webhook.url} name="Copy the webhook URL" />}
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <span className="font-medium">Authorization header</span>
        {shown ? (
          <>
            <span className="flex flex-wrap items-center gap-2">
              <code className="break-all font-mono text-xs">{shown}</code>
              <CopyButton text={shown} name="Copy the authorization header" />
            </span>
            <span className="text-muted-foreground">
              Shown once: paste it into {connection.title} now. Piggy keeps it encrypted.
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">
            {webhook.made
              ? "Made, and kept encrypted. Making a new one replaces it."
              : connection.hasSecret
                ? "Not made yet."
                : "Save the key first."}
          </span>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          disabled={!connection.hasSecret || make.isPending}
          onClick={() => make.mutate()}
        >
          {make.isPending && <Spinner />}
          {webhook.made ? "Make a new header value" : "Make the header value"}
        </Button>
      </div>
      <Help title="How to switch it on" steps={webhook.help} />
    </section>
  );
}

/**
 * One connector's card: its status and last check, its form, Check and
 * Remove, and its help. A setting the project holds too starts from the
 * project's value, and a line says when the saved one differs.
 */
function ConnectionCard({
  slug,
  connection,
  context,
}: {
  slug: string;
  connection: ConnectionInfo;
  context: ProjectContext;
}) {
  const queryClient = useQueryClient();
  const { kind, form } = connection;
  const [settings, setSettings] = useState(() =>
    draftOf(form.settings, connection.settings, context),
  );
  const [secret, setSecret] = useState(() => draftOf(form.secret, {}));
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["connections"] });
  const param = { slug, kind };

  const save = useMutation({
    mutationFn: () =>
      read(
        api.projects[":slug"].connections[":kind"].$put({
          param,
          json: saveBody(form, settings, secret),
        }),
      ),
    onSuccess: () => {
      setSecret(draftOf(form.secret, {}));
      return refresh();
    },
  });
  const check = useMutation({
    mutationFn: () => read(api.projects[":slug"].connections[":kind"].check.$post({ param })),
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: () => read(api.projects[":slug"].connections[":kind"].$delete({ param })),
    onSuccess: () => {
      setSettings(draftOf(form.settings, {}, context));
      setSecret(draftOf(form.secret, {}));
      return refresh();
    },
  });

  const issues = issuesOf(save.error);
  const state = stateOf(connection);
  const busy = save.isPending || check.isPending || remove.isPending;

  return (
    <Card role="region" aria-label={connection.title}>
      <CardHeader>
        <CardTitle>{connection.title}</CardTitle>
        <CardDescription>{connection.summary}</CardDescription>
        <CardAction>
          <ConnectionStatus state={state} />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {connection.saved && (
          <div className="flex flex-col gap-1 text-sm">
            <p className="text-muted-foreground">{lastCheck(connection)}</p>
            {state === "failing" && connection.lastError && (
              <p className="text-destructive">{connection.lastError}</p>
            )}
            {differences(connection, context).map((line) => (
              <p key={line} className="text-muted-foreground">
                {line}
              </p>
            ))}
          </div>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <FieldGroup>
            {form.settings.map((field) => (
              <TextField
                key={field.name}
                id={`${kind}-${field.name}`}
                field={field}
                value={settings[field.name] ?? ""}
                issues={issuesAt(issues, `settings.${field.name}`)}
                secret={false}
                saved={false}
                onChange={(value) => setSettings((s) => ({ ...s, [field.name]: value }))}
              />
            ))}
            {form.secret.map((field) => (
              <TextField
                key={field.name}
                id={`${kind}-${field.name}`}
                field={field}
                value={secret[field.name] ?? ""}
                issues={issuesAt(issues, `secret.${field.name}`)}
                secret
                // The stored secret surely holds its required fields; an optional one may be absent.
                saved={connection.hasSecret && !field.optional}
                onChange={(value) => setSecret((s) => ({ ...s, [field.name]: value }))}
              />
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>
                {save.isPending && <Spinner />}
                Save
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !connection.hasSecret}
                onClick={() => check.mutate()}
              >
                {check.isPending && <Spinner />}
                Check
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy || !connection.saved}
                onClick={() => {
                  if (window.confirm(`Remove the ${connection.title} connection and its key?`)) {
                    remove.mutate();
                  }
                }}
              >
                Remove
              </Button>
            </div>
          </FieldGroup>
        </form>
        <Help title="How to get the key" steps={connection.help} />
        {connection.webhook && (
          <Webhook slug={slug} connection={connection} webhook={connection.webhook} />
        )}
      </CardContent>
    </Card>
  );
}

/** A project's connections: the accounts Piggy reads for it, one card each. */
export function ConnectionsSection({ slug }: { slug: string }) {
  const { data: project } = useQuery(queries.project(slug));
  const { data: connections } = useQuery(queries.connections(slug));
  return (
    <Section id="connections" title="Connections">
      <p className="text-sm text-muted-foreground">
        The accounts Piggy reads for this project. Keys are encrypted and never shown again.
      </p>
      {connections && project ? (
        <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
          {connections.map((connection) => (
            <ConnectionCard
              // A new App Store id on the project starts the form again from it.
              key={`${connection.kind}:${project.context.appStoreId ?? ""}`}
              slug={slug}
              connection={connection}
              context={project.context}
            />
          ))}
        </div>
      ) : (
        <Skeleton className="h-60" />
      )}
    </Section>
  );
}
