import type { MomentsInput } from "@piggy/tool-moments";
import { FieldDescription } from "@piggy/ui/components/field";
import { useEffect } from "react";
import type { WatchInputsFormProps } from "../view.tsx";

/** Nothing to watch: the calendar is arithmetic, and reads nothing outside. */
export function WatchInputsForm({ onChange }: WatchInputsFormProps<MomentsInput>) {
  useEffect(() => onChange([]), [onChange]);
  return (
    <FieldDescription>
      Moments reads nothing outside: the holidays come from a library, the awareness days from a
      table and the sky from arithmetic, so a watch over it would find nothing new. Run it from its
      page, or open a project's Moments page.
    </FieldDescription>
  );
}
