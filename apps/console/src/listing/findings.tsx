import type { Finding } from "@piggy/listing";
import { number } from "../lib/format.ts";

type Of<K extends Finding["kind"]> = Extract<Finding, { kind: K }>;

/** Each kind of finding, in words. */
const says: { [K in Finding["kind"]]: (finding: Of<K>) => string } = {
  over: (f) => `${number(f.length - f.max)} ${f.unit} over its ${number(f.max)}.`,
  under: (f) => `Under ${f.min} ${f.unit}: Apple wants at least that.`,
  "must-not-use": (f) => `"${f.word}" must not be used.`,
  competitor: (f) => `Names a competitor, "${f.name}": Apple refuses other apps' names.`,
  "space-after-comma": () => "A space after a comma spends room for nothing.",
  "short-keyword": (f) => `"${f.keyword}" is under ${f.min} characters: Apple asks for more.`,
};

export const findingLine = (finding: Finding): string =>
  (says[finding.kind] as (f: Finding) => string)(finding);

/** A field's findings, beside it: each one line, in the danger token. */
export function Findings({ findings }: { findings: readonly Finding[] }) {
  if (findings.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm text-destructive">
      {findings.map((finding) => (
        <li key={findingLine(finding)}>{findingLine(finding)}</li>
      ))}
    </ul>
  );
}
