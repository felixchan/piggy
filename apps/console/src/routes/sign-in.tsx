import { Button } from "@piggy/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@piggy/ui/components/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { z } from "zod";
import { authClient } from "../lib/auth.ts";
import { verifyCode } from "../lib/two-factor.ts";

export const Route = createFileRoute("/sign-in")({
  validateSearch: z.object({ redirect: z.string().optional().catch(undefined) }),
  component: SignIn,
});

/** The sign-in: the password, then, where two-factor is on, a code. */
function SignIn() {
  const { redirect } = Route.useSearch();
  const router = useRouter();
  const queryClient = useQueryClient();
  /** The password was right and two-factor is on: a code is asked next. */
  const [askCode, setAskCode] = useState(false);

  const signedIn = () => {
    queryClient.removeQueries({ queryKey: ["session"] });
    router.history.push(redirect ?? "/");
  };

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>Piggy</CardTitle>
          <CardDescription>
            {askCode
              ? "Enter the code from your authenticator app, or a backup code."
              : "Sign in to the console."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {askCode ? (
            <CodeStep signedIn={signedIn} />
          ) : (
            <PasswordStep signedIn={signedIn} askCode={() => setAskCode(true)} />
          )}
        </CardContent>
      </Card>
    </main>
  );
}

/** A sign-in step's form: its fields, its one button, and its error. */
function StepForm({
  submit,
  action,
  children,
}: {
  submit: () => Promise<string | null>;
  action: string;
  children: (error: string | null) => ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setError(await submit());
        setPending(false);
      }}
    >
      <FieldGroup>
        {children(error)}
        <Button type="submit" disabled={pending}>
          {pending && <Spinner />}
          {action}
        </Button>
      </FieldGroup>
    </form>
  );
}

function PasswordStep({ signedIn, askCode }: { signedIn: () => void; askCode: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  return (
    <StepForm
      action="Sign in"
      submit={async () => {
        const { data, error } = await authClient.signIn.email({ email, password });
        if (error) return error.message ?? "Could not sign in.";
        if (data && "twoFactorRedirect" in data) askCode();
        else signedIn();
        return null;
      }}
    >
      {(error) => (
        <>
          <Field>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </Field>
          <Field data-invalid={error !== null}>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
            <FieldError>{error}</FieldError>
          </Field>
        </>
      )}
    </StepForm>
  );
}

function CodeStep({ signedIn }: { signedIn: () => void }) {
  const [code, setCode] = useState("");
  return (
    <StepForm
      action="Verify"
      submit={async () => {
        const { error } = await verifyCode(code);
        if (error) return error.message ?? "That code didn't match.";
        signedIn();
        return null;
      }}
    >
      {(error) => (
        <Field data-invalid={error !== null}>
          <FieldLabel htmlFor="code">Code</FieldLabel>
          <Input
            id="code"
            autoComplete="one-time-code"
            autoFocus
            className="font-mono"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            required
          />
          <FieldError>{error}</FieldError>
        </Field>
      )}
    </StepForm>
  );
}
