import { type AgentChanges, type CapKey, type NewAgent, type ScopeKey, scopes } from "@piggy/door";
import { Button } from "@piggy/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Checks } from "../components/checks.tsx";
import type { Option } from "../components/choice.tsx";
import {
  type AgentPage,
  api,
  type Issue,
  issuesAt,
  issuesOf,
  type Keyed,
  read,
} from "../lib/api.ts";
import { capsOf } from "../lib/door.ts";
import { queries } from "../lib/queries.ts";

const scopeOptions: Option<ScopeKey>[] = Object.entries(scopes).map(([key, scope]) => ({
  value: key as ScopeKey,
  label: scope.title,
  description: scope.allows,
}));

/** What an agent may do, as the forms set it: its scopes, its projects and its caps a day. */
function Limits({
  chosen,
  setChosen,
  within,
  setWithin,
  caps,
  setCaps,
  at,
}: {
  chosen: ScopeKey[];
  setChosen: (scopes: ScopeKey[]) => void;
  within: string[];
  setWithin: (projects: string[]) => void;
  caps: Record<string, string>;
  setCaps: (caps: Record<string, string>) => void;
  at: (field: string) => Issue[];
}) {
  const door = useQuery(queries.door()).data;
  const projects = useQuery(queries.projects()).data ?? [];
  const projectOptions = projects.map((p) => ({ value: p.slug, label: p.name, hue: p.hue }));
  return (
    <>
      <Checks id="scope" legend="Scopes" options={scopeOptions} value={chosen} onChange={setChosen}>
        <FieldError errors={at("scopes")} />
      </Checks>
      {projectOptions.length > 0 && (
        <Checks
          id="project"
          legend="Projects"
          options={projectOptions}
          value={within}
          onChange={setWithin}
        >
          <FieldDescription>None ticked: every project.</FieldDescription>
          <FieldError errors={at("projects")} />
        </Checks>
      )}
      <FieldSet>
        <FieldLegend variant="label">Caps a day</FieldLegend>
        <div className="grid gap-4 sm:grid-cols-2">
          {(door?.caps ?? []).map((cap) => (
            <Field key={cap.key} data-invalid={at(`caps.${cap.key}`).length > 0}>
              <FieldLabel htmlFor={`cap-${cap.key}`}>{cap.title}</FieldLabel>
              <Input
                id={`cap-${cap.key}`}
                type="number"
                min={0}
                inputMode="numeric"
                value={caps[cap.key as CapKey] ?? ""}
                placeholder={String(cap.perDay)}
                onChange={(event) => setCaps({ ...caps, [cap.key]: event.target.value })}
              />
              <FieldError errors={at(`caps.${cap.key}`)} />
            </Field>
          ))}
        </div>
        <FieldDescription>Empty: the default, shown faint.</FieldDescription>
      </FieldSet>
    </>
  );
}

/**
 * Make an agent: its name and title, its scopes from the registry with
 * their lines, its projects (none ticked: every project), and its caps
 * (empty: the registry's default). Made, it answers with the key, once.
 */
export function NewAgentForm({
  onMade,
  onCancel,
}: {
  onMade: (keyed: Keyed) => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [chosen, setChosen] = useState<ScopeKey[]>(["read"]);
  const [within, setWithin] = useState<string[]>([]);
  const [caps, setCaps] = useState<Record<string, string>>({});
  const make = useMutation({
    mutationFn: (json: NewAgent) => read(api.agents.$post({ json })),
    onSuccess: async (keyed) => {
      await queryClient.invalidateQueries({ queryKey: ["agents"] });
      onMade(keyed);
    },
  });
  const at = (field: string) => issuesAt(issuesOf(make.error), field);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        make.mutate({ name, title, scopes: chosen, projects: within, caps: capsOf(caps) });
      }}
    >
      <FieldGroup>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={at("name").length > 0}>
            <FieldLabel htmlFor="agent-name">Name</FieldLabel>
            <Input
              id="agent-name"
              value={name}
              placeholder="assistant"
              aria-invalid={at("name").length > 0}
              onChange={(event) => setName(event.target.value)}
            />
            <FieldDescription>Lowercase letters, digits and single hyphens.</FieldDescription>
            <FieldError errors={at("name")} />
          </Field>
          <Field data-invalid={at("title").length > 0}>
            <FieldLabel htmlFor="agent-title">Title</FieldLabel>
            <Input
              id="agent-title"
              value={title}
              placeholder="Assistant"
              aria-invalid={at("title").length > 0}
              onChange={(event) => setTitle(event.target.value)}
            />
            <FieldError errors={at("title")} />
          </Field>
        </div>
        <Limits
          chosen={chosen}
          setChosen={setChosen}
          within={within}
          setWithin={setWithin}
          caps={caps}
          setCaps={setCaps}
          at={at}
        />
        <Field orientation="horizontal">
          <Button type="submit" disabled={make.isPending || name === "" || title.trim() === ""}>
            {make.isPending && <Spinner />}
            Make the agent
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}

/**
 * Change an agent once it is made: its title, scopes, projects and caps.
 * Its key stays; its next call reads the new limits.
 */
export function EditAgentForm({
  agent,
  onDone,
}: {
  agent: AgentPage["agent"];
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(agent.title);
  const [chosen, setChosen] = useState<ScopeKey[]>(agent.scopes);
  const [within, setWithin] = useState<string[]>(agent.projects);
  const [caps, setCaps] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(agent.caps).map(([key, limit]) => [key, String(limit)])),
  );
  const save = useMutation({
    mutationFn: (json: AgentChanges) =>
      read(api.agents[":name"].$patch({ param: { name: agent.name }, json })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["agents"] });
      onDone();
    },
  });
  const at = (field: string) => issuesAt(issuesOf(save.error), field);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ title, scopes: chosen, projects: within, caps: capsOf(caps) });
      }}
    >
      <FieldGroup>
        <Field data-invalid={at("title").length > 0}>
          <FieldLabel htmlFor="agent-title">Title</FieldLabel>
          <Input
            id="agent-title"
            value={title}
            aria-invalid={at("title").length > 0}
            onChange={(event) => setTitle(event.target.value)}
          />
          <FieldError errors={at("title")} />
        </Field>
        <Limits
          chosen={chosen}
          setChosen={setChosen}
          within={within}
          setWithin={setWithin}
          caps={caps}
          setCaps={setCaps}
          at={at}
        />
        <Field orientation="horizontal">
          <Button type="submit" disabled={save.isPending || title.trim() === ""}>
            {save.isPending && <Spinner />}
            Save the agent
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}
