import { Button } from "@piggy/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@piggy/ui/components/card";
import { Field, FieldGroup, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { CopyButton } from "../components/copy-button.tsx";
import type { Keyed } from "../lib/api.ts";
import { connectionLines } from "../lib/door.ts";

/**
 * An agent's key, shown once: Piggy keeps only its hash, so this card is
 * the only place it is ever seen. Beside it, the door's address to give the
 * agent, each with Copy, and both at once.
 */
export function KeyOnce({ keyed, onDone }: { keyed: Keyed; onDone: () => void }) {
  return (
    <Card className="max-w-3xl border-primary">
      <CardHeader>
        <CardTitle>{keyed.agent.title}'s key, shown once</CardTitle>
        <CardDescription>
          Piggy keeps only its hash. Copy it into the agent's settings now; if it is lost, replace
          it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="agent-key">Key</FieldLabel>
            <div className="flex gap-2">
              <Input id="agent-key" readOnly value={keyed.key} className="font-mono" />
              <CopyButton text={keyed.key} name="Copy the key" />
            </div>
          </Field>
          <Field>
            <FieldLabel htmlFor="agent-address">MCP address</FieldLabel>
            <div className="flex gap-2">
              <Input id="agent-address" readOnly value={keyed.address} className="font-mono" />
              <CopyButton text={keyed.address} name="Copy the address" />
            </div>
          </Field>
          <Field orientation="horizontal">
            <CopyButton text={connectionLines(keyed.address, keyed.key)} label="Copy both" />
            <Button onClick={onDone}>I've saved it</Button>
          </Field>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}
