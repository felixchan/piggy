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
import { Field, FieldError, FieldGroup, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { CopyButton } from "../components/copy-button.tsx";
import { QrCode } from "../components/qr-code.tsx";
import { authClient } from "../lib/auth.ts";
import { secretOf } from "../lib/two-factor.ts";

/**
 * Where the owner's two-factor stands on this page: off; the password asked
 * before turning it on; the QR code and its secret, waiting for a code; the
 * backup codes, shown once; on; and the password and a code asked before
 * turning it off.
 */
type Step =
  | { at: "off" }
  | { at: "password" }
  | { at: "scan"; totpURI: string; backupCodes: string[] }
  | { at: "codes"; backupCodes: string[] }
  | { at: "on" }
  | { at: "turn-off" };

type Go = (step: Step) => void;
type StepProps<At extends Step["at"]> = { step: Extract<Step, { at: At }>; go: Go };

/** Each step's view, and whether two-factor is on while it shows. */
const steps: { [At in Step["at"]]: { on: boolean; View: (props: StepProps<At>) => ReactNode } } = {
  off: {
    on: false,
    View: ({ go }) => <Button onClick={() => go({ at: "password" })}>Turn on two-factor</Button>,
  },
  password: { on: false, View: ({ go }) => <PasswordStep go={go} /> },
  scan: { on: false, View: ({ step, go }) => <ScanStep {...step} go={go} /> },
  codes: { on: true, View: ({ step, go }) => <CodesStep {...step} go={go} /> },
  on: {
    on: true,
    View: ({ go }) => (
      <Button variant="outline" onClick={() => go({ at: "turn-off" })}>
        Turn off two-factor
      </Button>
    ),
  },
  "turn-off": { on: true, View: ({ go }) => <TurnOffStep go={go} /> },
};

/** Settings' Two-factor card: Better Auth's TOTP, turned on and off by the owner. */
export function TwoFactorCard({ enabled }: { enabled: boolean }) {
  const [step, go] = useState<Step>({ at: enabled ? "on" : "off" });
  const { on, View } = steps[step.at] as {
    on: boolean;
    View: (props: { step: Step; go: Go }) => ReactNode;
  };
  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle>Two-factor</CardTitle>
        <CardDescription>
          {on
            ? "Sign-in asks for your password and a code from your authenticator app."
            : "Sign-in asks only for your password. Turn on two-factor to ask for a code from an authenticator app too."}
        </CardDescription>
        <CardAction>
          <Badge variant={on ? "default" : "outline"}>{on ? "On" : "Off"}</Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
        <View step={step} go={go} />
      </CardContent>
    </Card>
  );
}

/** A form with one action and Cancel; `submit` answers the error to show, or null. */
function StepForm({
  submit,
  action,
  cancel,
  children,
}: {
  submit: (form: FormData) => Promise<string | null>;
  action: string;
  cancel: () => void;
  children: (error: string | null) => ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setPending(true);
        setError(await submit(form));
        setPending(false);
      }}
    >
      <FieldGroup>
        {children(error)}
        <Field orientation="horizontal">
          <Button type="submit" disabled={pending}>
            {pending && <Spinner />}
            {action}
          </Button>
          <Button type="button" variant="ghost" onClick={cancel}>
            Cancel
          </Button>
        </Field>
      </FieldGroup>
    </form>
  );
}

const field = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

function PasswordField({ error }: { error?: string | null }) {
  return (
    <Field data-invalid={error != null}>
      <FieldLabel htmlFor="two-factor-password">Password</FieldLabel>
      <Input
        id="two-factor-password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />
      <FieldError>{error}</FieldError>
    </Field>
  );
}

function CodeField({ error, label }: { error: string | null; label: string }) {
  return (
    <Field data-invalid={error !== null}>
      <FieldLabel htmlFor="two-factor-code">{label}</FieldLabel>
      <Input
        id="two-factor-code"
        name="code"
        autoComplete="one-time-code"
        className="w-full font-mono sm:w-48"
        required
      />
      <FieldError>{error}</FieldError>
    </Field>
  );
}

/** The session read again, so the console sees two-factor on or off at once. */
const useSessionRefresh = () => {
  const queryClient = useQueryClient();
  const router = useRouter();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: ["session"] });
    await router.invalidate();
  };
};

function PasswordStep({ go }: { go: Go }) {
  return (
    <StepForm
      action="Continue"
      cancel={() => go({ at: "off" })}
      submit={async (form) => {
        const { data, error } = await authClient.twoFactor.enable({
          password: String(form.get("password") ?? ""),
        });
        if (error || data?.method !== "totp") return error?.message ?? "Could not start.";
        go({ at: "scan", totpURI: data.totpURI, backupCodes: data.backupCodes });
        return null;
      }}
    >
      {(error) => <PasswordField error={error} />}
    </StepForm>
  );
}

function ScanStep({
  totpURI,
  backupCodes,
  go,
}: {
  totpURI: string;
  backupCodes: string[];
  go: Go;
}) {
  const secret = secretOf(totpURI);
  return (
    <StepForm
      action="Confirm"
      cancel={() => go({ at: "off" })}
      submit={async (form) => {
        const { error } = await authClient.twoFactor.verifyTotp({ code: field(form, "code") });
        if (error) return error.message ?? "That code didn't match.";
        // The session is read again on "I've saved them": reading it now could
        // swap the page before the codes are seen.
        go({ at: "codes", backupCodes });
        return null;
      }}
    >
      {(error) => (
        <>
          <p className="text-sm">
            Scan the QR code with an authenticator app, or type the secret into it, then enter the
            code it shows.
          </p>
          <QrCode text={totpURI} label="QR code for an authenticator app" className="size-48" />
          <Field>
            <FieldLabel htmlFor="two-factor-secret">Secret</FieldLabel>
            <div className="flex gap-2">
              <Input id="two-factor-secret" readOnly value={secret} className="font-mono" />
              <CopyButton text={secret} name="Copy the secret" />
            </div>
          </Field>
          <CodeField error={error} label="Code from the app" />
        </>
      )}
    </StepForm>
  );
}

function CodesStep({ backupCodes, go }: { backupCodes: string[]; go: Go }) {
  const refresh = useSessionRefresh();
  return (
    <FieldGroup>
      <p className="text-sm">
        Two-factor is on. These backup codes are shown once: each signs in once in place of the
        app's code. Keep them in your password manager.
      </p>
      <ul aria-label="Backup codes" className="grid grid-cols-2 gap-2 font-mono text-sm">
        {backupCodes.map((code) => (
          <li key={code} className="rounded-md border px-2 py-1">
            {code}
          </li>
        ))}
      </ul>
      <Field orientation="horizontal">
        <CopyButton text={backupCodes.join("\n")} label="Copy the codes" />
        <Button
          onClick={async () => {
            go({ at: "on" });
            await refresh();
          }}
        >
          I've saved them
        </Button>
      </Field>
    </FieldGroup>
  );
}

function TurnOffStep({ go }: { go: Go }) {
  const refresh = useSessionRefresh();
  return (
    <StepForm
      action="Turn off"
      cancel={() => go({ at: "on" })}
      submit={async (form) => {
        // The plugin asks for the password; Piggy's hook asks for the code
        // too (the api's `auth.ts`), so the body carries both.
        const body = { password: String(form.get("password") ?? ""), code: field(form, "code") };
        const { error } = await authClient.twoFactor.disable(body);
        if (error) return error.message ?? "Could not turn it off.";
        go({ at: "off" });
        await refresh();
        return null;
      }}
    >
      {(error) => (
        <>
          <PasswordField />
          <CodeField error={error} label="Code from the app, or a backup code" />
        </>
      )}
    </StepForm>
  );
}
