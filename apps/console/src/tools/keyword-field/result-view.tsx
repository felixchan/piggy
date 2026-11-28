import {
  type ExclusionReason,
  KEYWORD_FIELD_LIMIT,
  KEYWORD_SEPARATOR,
  type KeywordFieldOutput,
} from "@piggy/tool-keyword-field";
import { Badge } from "@piggy/ui/components/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@piggy/ui/components/table";
import { Fragment, type ReactNode } from "react";
import { CopyButton } from "../../components/copy-button.tsx";
import { counted } from "../../lib/format.ts";
import type { ResultViewProps } from "../view.tsx";

/** Each reason a word stays out, in words. */
const reasonLabels: Record<ExclusionReason, string> = {
  title: "in the title",
  subtitle: "in the subtitle",
  "never-worth": "never worth the room",
  "must-not-use": "must not use",
  listed: "already listed",
  "no-room": "no room",
};

/** What this tool cannot know, said once on every result. */
const LIMITS =
  "The rules are the craft's account of how the store matches words, not Apple's; its plural table is a small English one.";

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      {children}
    </div>
  );
}

/** The field as it is pasted, free to wrap after a comma and never inside a word. */
function FieldWords({ field }: { field: string }) {
  return field.split(KEYWORD_SEPARATOR).map((word, index) => (
    <Fragment key={word}>
      {index > 0 && (
        <>
          {KEYWORD_SEPARATOR}
          <wbr />
        </>
      )}
      {word}
    </Fragment>
  ));
}

export function ResultView({ output }: ResultViewProps<KeywordFieldOutput>) {
  const spare = KEYWORD_FIELD_LIMIT - output.length;
  const covered = output.coverage.filter((c) => c.covered).length;

  return (
    <div className="flex flex-col gap-6">
      <Part title="The field">
        <div className="flex items-start gap-2">
          <code className="min-w-0 flex-1 rounded-md bg-muted px-3 py-2 font-mono text-sm break-words">
            {output.field ? <FieldWords field={output.field} /> : "(empty)"}
          </code>
          <CopyButton text={output.field} />
        </div>
        <p className="text-sm">
          {output.length} of {KEYWORD_FIELD_LIMIT} characters
          {spare > 0 ? `, ${spare} to spare` : ", full"}.
        </p>
      </Part>
      <Part title={`Coverage: ${covered} of ${counted(output.coverage.length, "term", "terms")}`}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Term</TableHead>
              <TableHead>Searched</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {output.coverage.map((c) => (
              <TableRow key={c.term}>
                <TableCell className="font-medium whitespace-normal">{c.term}</TableCell>
                <TableCell>
                  {c.covered ? (
                    <Badge variant="secondary">Covered</Badge>
                  ) : (
                    <Badge variant="destructive">Missing {c.missing.join(", ")}</Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Part>
      {output.excluded.length > 0 && (
        <Part title="Left out">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Word</TableHead>
                <TableHead>Why</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {output.excluded.map((e) => (
                <TableRow key={e.word}>
                  <TableCell className="font-mono">{e.word}</TableCell>
                  <TableCell className="text-muted-foreground">{reasonLabels[e.reason]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Part>
      )}
      <p className="text-xs text-muted-foreground">{LIMITS}</p>
    </div>
  );
}
