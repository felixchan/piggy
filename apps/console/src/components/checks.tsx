import { Checkbox } from "@piggy/ui/components/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@piggy/ui/components/field";
import type { ReactNode } from "react";
import type { Option } from "./choice.tsx";

/**
 * Several choices from a short list: a checkbox each, fed from a table of
 * options. Options with a description stack, one a row, each with its line.
 */
export function Checks<V extends string>({
  id,
  legend,
  options,
  value,
  onChange,
  children,
}: {
  /** Prefixes each checkbox's id. */
  id: string;
  legend: string;
  options: readonly Option<V>[];
  value: readonly V[];
  onChange: (value: V[]) => void;
  /** What follows the boxes: a description, the field's errors. */
  children?: ReactNode;
}) {
  const toggle = (option: V, on: boolean) =>
    onChange(on ? [...new Set([...value, option])] : value.filter((v) => v !== option));
  return (
    <FieldSet>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <div
        className={
          options.some((option) => option.description)
            ? "flex flex-col gap-3"
            : "grid grid-cols-2 gap-2 sm:grid-cols-3"
        }
      >
        {options.map((option) => (
          <Field key={option.value} orientation="horizontal">
            <Checkbox
              id={`${id}-${option.value}`}
              checked={value.includes(option.value)}
              onCheckedChange={(on) => toggle(option.value, on)}
            />
            {option.description ? (
              <FieldContent>
                <FieldLabel htmlFor={`${id}-${option.value}`} className="font-normal">
                  {option.label}
                </FieldLabel>
                <FieldDescription>{option.description}</FieldDescription>
              </FieldContent>
            ) : (
              <FieldLabel htmlFor={`${id}-${option.value}`} className="font-normal">
                {option.label}
              </FieldLabel>
            )}
          </Field>
        ))}
      </div>
      {children}
    </FieldSet>
  );
}
