import { Button } from "@piggy/ui/components/button";
import { CheckIcon, CopyIcon } from "lucide-react";
import { useState } from "react";

/**
 * Copies text to the clipboard: the text itself, or what `text` fetches
 * when pressed.
 */
export function CopyButton({
  text,
  label = "Copy",
  name,
}: {
  text: string | (() => Promise<string>);
  label?: string;
  /** What it copies, for a reader of the page, where `label` alone does not say. */
  name?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={name}
      onClick={async () => {
        await navigator.clipboard.writeText(typeof text === "string" ? text : await text());
        setCopied(true);
      }}
    >
      {copied ? <CheckIcon /> : <CopyIcon />}
      {copied ? "Copied" : label}
    </Button>
  );
}
