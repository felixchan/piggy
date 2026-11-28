import { Button } from "@piggy/ui/components/button";
import { Card, CardContent } from "@piggy/ui/components/card";
import { Field, FieldGroup, FieldLabel } from "@piggy/ui/components/field";
import { type Theme, themes, useTheme } from "@piggy/ui/components/theme";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { LogOutIcon } from "lucide-react";
import { Choice } from "../../components/choice.tsx";
import { Page } from "../../components/page.tsx";
import { authClient } from "../../lib/auth.ts";
import { TwoFactorCard } from "../../settings/two-factor.tsx";

export const Route = createFileRoute("/_app/settings")({ component: Settings });

const themeLabels: Record<Theme, string> = { system: "The system's", light: "Light", dark: "Dark" };

function Settings() {
  const { user, twoFactorFirst } = Route.useRouteContext();
  const { theme, setTheme } = useTheme();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return (
    <Page
      title="Settings"
      description={twoFactorFirst ? "Turn on two-factor first: this box asks for it." : undefined}
    >
      {twoFactorFirst && <TwoFactorCard enabled={user.twoFactorEnabled} />}
      <Card className="max-w-xl">
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel>Owner</FieldLabel>
              <p className="text-sm">{user.email}</p>
            </Field>
            <Field>
              <FieldLabel htmlFor="theme">Theme</FieldLabel>
              <Choice
                id="theme"
                label="Theme"
                className="w-full sm:w-48"
                value={theme}
                options={themes.map((t) => ({ value: t, label: themeLabels[t] }))}
                onChange={setTheme}
              />
            </Field>
            <Field orientation="horizontal">
              <Button
                variant="outline"
                onClick={async () => {
                  await authClient.signOut();
                  queryClient.clear();
                  await navigate({ to: "/sign-in" });
                }}
              >
                <LogOutIcon />
                Sign out
              </Button>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>
      {!twoFactorFirst && <TwoFactorCard enabled={user.twoFactorEnabled} />}
    </Page>
  );
}
