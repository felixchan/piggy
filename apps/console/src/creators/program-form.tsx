import type { StorefrontCode } from "@piggy/core";
import {
  type FreePeriod,
  freePeriodKeys,
  freePeriods,
  type PayoutDeclaration,
  type ProgramSettingKey,
  type ProgramSettings,
  programSettingKeys,
  programSettings,
  type Weekday,
  weekdays,
} from "@piggy/creators";
import { Button } from "@piggy/ui/components/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@piggy/ui/components/field";
import { Input } from "@piggy/ui/components/input";
import { Spinner } from "@piggy/ui/components/spinner";
import { Switch } from "@piggy/ui/components/switch";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Checks } from "../components/checks.tsx";
import { Choice, countryOptions } from "../components/choice.tsx";
import { api, issuesAt, issuesOf, read, reasonOf } from "../lib/api.ts";
import { type SettingMoney, settingText } from "../lib/creators.ts";
import { rampOf, rampText, weekdayTitle } from "../lib/outreach.ts";
import { queries } from "../lib/queries.ts";

/** What one setting's control is given: its id, its value, and how to change it. */
interface EditorProps<K extends ProgramSettingKey> {
  id: string;
  slug: string;
  value: ProgramSettings[K];
  onChange: (value: ProgramSettings[K]) => void;
  /** The program's currency and provider, which some settings are read against. */
  money: SettingMoney;
}

type Editor<K extends ProgramSettingKey> = (props: EditorProps<K>) => ReactNode;

/** A list of whole numbers, typed with commas: "4, 7". */
const numbers = (text: string): number[] =>
  text
    .split(",")
    .map((cell) => cell.trim())
    .filter(Boolean)
    .map(Number);

/** A whole number, typed: every setting that is one. */
const whole = ({
  id,
  value,
  onChange,
}: {
  id: string;
  value: number;
  onChange: (value: number) => void;
}) => (
  <Input
    id={id}
    type="number"
    inputMode="numeric"
    className="max-w-40"
    value={String(value)}
    onChange={(event) => onChange(Number(event.target.value))}
  />
);

/** A whole number or none, typed: a setting whose none is someone else's default. */
const wholeOrNone = ({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder: string;
}) => (
  <Input
    id={id}
    type="number"
    inputMode="numeric"
    className="max-w-40"
    value={value === null ? "" : String(value)}
    placeholder={placeholder}
    onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
  />
);

const NO_PLAN = "none";

/** One line of text, or none: every setting that is a host, a package or a version. */
const text =
  (placeholder: string) =>
  ({
    id,
    value,
    onChange,
  }: {
    id: string;
    value: string | null;
    onChange: (value: string | null) => void;
  }) => (
    <Input
      id={id}
      className="max-w-80"
      value={value ?? ""}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value.trim() === "" ? null : event.target.value)}
    />
  );

/** The plan the program's offer opens, picked from the app's own plans at App Store Connect. */
const PlanPicker: Editor<"appleSubscriptionId"> = ({ id, slug, value, onChange, money }) => {
  const plans = useQuery(queries.plans(slug)).data;
  if (plans === undefined) return <Spinner />;
  if ("reason" in plans) {
    return (
      <span className="text-sm text-muted-foreground">
        {settingText.appleSubscriptionId(value, money)}. {plans.reason}
      </span>
    );
  }
  return (
    <Choice
      id={id}
      label="Plan the offer opens"
      value={value ?? NO_PLAN}
      options={[
        { value: NO_PLAN, label: "None picked" },
        ...plans.plans.map((plan) => ({
          value: plan.id,
          label: `${plan.name} (${plan.productId})`,
        })),
      ]}
      onChange={(next) => onChange(next === NO_PLAN ? null : next)}
    />
  );
};

/**
 * **Each setting's control, by its key:** what the settings page draws for
 * it. A new setting in core's registry is one row here.
 */
const editors: { [K in ProgramSettingKey]: Editor<K> } = {
  enabled: ({ id, value, onChange }) => (
    <Switch id={id} checked={value} onCheckedChange={(on) => onChange(on)} />
  ),
  shareBps: whole,
  windowMonths: whole,
  freePeriod: ({ id, value, onChange }) => (
    <Choice<FreePeriod>
      id={id}
      label="Free period"
      value={value}
      options={freePeriodKeys.map((key) => ({ value: key, label: freePeriods[key].title }))}
      onChange={onChange}
    />
  ),
  appleSubscriptionId: PlanPicker,
  androidOfferTag: ({ id, value, onChange }) => (
    <Input
      id={id}
      className="max-w-64"
      value={value ?? ""}
      placeholder="partners"
      onChange={(event) => onChange(event.target.value.trim() === "" ? null : event.target.value)}
    />
  ),
  feeMenuCents: ({ id, value, onChange }) => (
    <Input
      id={id}
      className="max-w-64"
      defaultValue={value.join(", ")}
      placeholder="5000, 10000, 20000"
      onChange={(event) => onChange(numbers(event.target.value))}
    />
  ),
  holdDays: whole,
  minimumCents: whole,
  payday: whole,
  refundGraceDays: whole,
  payoutProvider: ({ id, value, onChange }) => (
    <Input
      id={id}
      className="max-w-40"
      value={value}
      placeholder={programSettings.payoutProvider.default}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  taxThresholdCents: ({ id, value, onChange, money }) =>
    wholeOrNone({
      id,
      value,
      onChange,
      placeholder: String(money.provider.yearEnd?.defaultThresholdCents ?? ""),
    }),
  checkLagDays: whole,
  checkThresholdBps: whole,
  territories: ({ id, value, onChange }) => (
    <Checks<StorefrontCode>
      id={id}
      legend="Territories"
      options={countryOptions}
      value={value}
      onChange={onChange}
    />
  ),
  outreachDailyCap: whole,
  outreachRamp: ({ id, value, onChange }) => (
    <Input
      id={id}
      className="max-w-96"
      defaultValue={rampText(value)}
      placeholder="0:5, 7:10, 14:15, 21:20, 28:30"
      onChange={(event) => onChange(rampOf(event.target.value))}
    />
  ),
  outreachWindow: ({ id, value, onChange }) => (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 text-sm">
        <Input
          id={id}
          aria-label="Opens at"
          type="number"
          inputMode="numeric"
          className="max-w-20"
          value={String(value.from)}
          onChange={(event) => onChange({ ...value, from: Number(event.target.value) })}
        />
        <span>:00 until</span>
        <Input
          aria-label="Closes at"
          type="number"
          inputMode="numeric"
          className="max-w-20"
          value={String(value.until)}
          onChange={(event) => onChange({ ...value, until: Number(event.target.value) })}
        />
        <span>:00</span>
      </div>
      <Checks<Weekday>
        id={`${id}-days`}
        legend="Days"
        options={weekdays.map((day) => ({ value: day, label: weekdayTitle(day) }))}
        value={value.days}
        onChange={(days) => onChange({ ...value, days })}
      />
    </div>
  ),
  followUpDays: ({ id, value, onChange }) => (
    <Input
      id={id}
      className="max-w-40"
      defaultValue={value.join(", ")}
      placeholder="4, 7"
      onChange={(event) => onChange(numbers(event.target.value))}
    />
  ),
  maxFollowUps: whole,
  pitchReviews: whole,
  goHost: text("go.example.com"),
  creatorsHost: text("creators.example.com"),
  androidPackage: text("com.example.app"),
  agreementVersion: text("v0"),
  outreachLinkHosts: ({ id, value, onChange }) => (
    <Input
      id={id}
      className="max-w-96"
      defaultValue={value.join(", ")}
      placeholder="example.com"
      onChange={(event) =>
        onChange(
          event.target.value
            .split(",")
            .map((cell) => cell.trim())
            .filter(Boolean),
        )
      }
    />
  ),
};

/**
 * **The settings the program's provider words, each a row:** its title
 * and line in the provider's terms, or null where the provider has no
 * such thing (no year-end form, no threshold).
 */
const providerWords: Partial<
  Record<ProgramSettingKey, (provider: PayoutDeclaration) => { title: string; line: string } | null>
> = {
  taxThresholdCents: ({ yearEnd }) =>
    yearEnd && { title: `${yearEnd.one} threshold`, line: yearEnd.thresholdLine },
};

/**
 * The program's settings, each with its title, its line from the
 * registry (or the provider's own words), what it is now, and its
 * control. Saved together.
 */
export function ProgramForm({
  slug,
  program,
  money,
}: {
  slug: string;
  program: ProgramSettings;
  money: SettingMoney;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ProgramSettings>(program);
  const save = useMutation({
    mutationFn: () =>
      read(api.projects[":slug"].creators.program.$patch({ param: { slug }, json: draft })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queries.program(slug).queryKey }),
  });
  const issues = issuesOf(save.error);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <ul aria-label="Settings" className="divide-y rounded-lg border">
        {programSettingKeys.map((key) => {
          const own = providerWords[key];
          const words = own ? own(money.provider) : programSettings[key];
          if (words === null) return null;
          const Control = editors[key] as Editor<typeof key>;
          const id = `program-${key}`;
          const at = issuesAt(issues, key);
          return (
            <li key={key} aria-label={words.title} className="p-3">
              <Field data-invalid={at.length > 0} className="gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <FieldLabel htmlFor={id}>{words.title}</FieldLabel>
                  <span className="text-sm tabular-nums text-muted-foreground">
                    {(settingText[key] as (value: unknown, money: SettingMoney) => string)(
                      program[key],
                      money,
                    )}
                  </span>
                </div>
                <FieldDescription>{words.line}</FieldDescription>
                <Control
                  id={id}
                  slug={slug}
                  value={draft[key]}
                  money={money}
                  onChange={(value) => setDraft({ ...draft, [key]: value })}
                />
                <FieldError errors={at} />
              </Field>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Spinner />}
          {save.isSuccess ? "Saved" : "Save the program"}
        </Button>
        {save.error && issues.length === 0 && (
          <p className="text-sm text-destructive">{reasonOf(save.error) ?? "It didn't save."}</p>
        )}
      </div>
    </form>
  );
}
