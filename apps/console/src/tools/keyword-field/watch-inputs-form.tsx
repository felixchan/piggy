import type { KeywordFieldInput } from "@piggy/tool-keyword-field";
import { FieldDescription } from "@piggy/ui/components/field";
import { useEffect } from "react";
import type { WatchInputsFormProps } from "../view.tsx";

/** Nothing to watch: the field changes only when its words do. */
export function WatchInputsForm({ onChange }: WatchInputsFormProps<KeywordFieldInput>) {
  useEffect(() => onChange([]), [onChange]);
  return (
    <FieldDescription>
      The keyword field reads nothing outside, so a watch over it would give the same field every
      time. Run it from its page when the title, the subtitle or the terms change.
    </FieldDescription>
  );
}
