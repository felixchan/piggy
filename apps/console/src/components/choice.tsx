import { type ProjectHue, type StorefrontCode, storefronts } from "@piggy/core";
import { ProjectDot } from "@piggy/ui/components/project-dot";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@piggy/ui/components/select";
import { country } from "../lib/format.ts";

export interface Option<V extends string> {
  value: V;
  label: string;
  /** A project's hue, drawn as its dot. */
  hue?: ProjectHue;
  /** A line under the label, where a checkbox needs saying what it allows. */
  description?: string;
}

/** Every storefront, as the options of a choice. */
export const countryOptions: readonly Option<StorefrontCode>[] = storefronts.map((s) => ({
  value: s.code,
  label: country(s.code),
}));

/** One choice from a short list: the kit's select, fed from a table of options. */
export function Choice<V extends string>({
  id,
  label,
  value,
  options,
  onChange,
  className,
}: {
  id?: string;
  label: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (value: V) => void;
  className?: string;
}) {
  const items = options.map((option) => ({ value: option.value, label: option.label }));
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next as V);
      }}
    >
      <SelectTrigger id={id} aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.hue && <ProjectDot hue={option.hue} />}
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
