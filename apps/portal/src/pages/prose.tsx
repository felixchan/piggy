import type { Child } from "hono/jsx";

/**
 * **The portal's files as pages:** the little markdown they are written
 * in (headings, paragraphs, lists, a quote, bold, emphasis and links),
 * drawn as plain elements. Their words are the repository's, never a
 * visitor's, and every one is escaped by the JSX.
 */

const inline = (text: string): Child[] => {
  const out: Child[] = [];
  const pattern = /\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    out.push(text.slice(at, match.index));
    const [, bold, em, code, label, href] = match;
    if (bold !== undefined) out.push(<strong>{bold}</strong>);
    else if (em !== undefined) out.push(<em>{em}</em>);
    else if (code !== undefined) out.push(<code>{code}</code>);
    else out.push(<a href={href}>{label}</a>);
    at = (match.index ?? 0) + match[0].length;
  }
  out.push(text.slice(at));
  return out;
};

type Block =
  | { kind: "heading"; level: 1 | 2 | 3; text: string }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "paragraph"; text: string };

/** A block of lines: what its first line opens. */
const blockOf = (lines: string[]): Block => {
  const first = lines[0] ?? "";
  const heading = /^(#{1,3})\s+(.*)$/.exec(first);
  if (heading) {
    return {
      kind: "heading",
      level: (heading[1]?.length ?? 1) as 1 | 2 | 3,
      text: heading[2] ?? "",
    };
  }
  if (/^>\s?/.test(first)) {
    return { kind: "quote", text: lines.map((line) => line.replace(/^>\s?/, "")).join(" ") };
  }
  const item = /^(?:[-*]|\d+\.)\s+/;
  if (item.test(first)) {
    const items: string[] = [];
    for (const line of lines) {
      if (item.test(line)) items.push(line.replace(item, ""));
      else items[items.length - 1] = `${items.at(-1) ?? ""} ${line.trim()}`;
    }
    return { kind: "list", ordered: /^\d+\./.test(first), items };
  }
  return { kind: "paragraph", text: lines.map((line) => line.trim()).join(" ") };
};

/** The blocks of a text: split at blank lines, a heading always its own. */
const blocksOf = (text: string): Block[] =>
  text
    .split(/\n\s*\n/)
    .flatMap((chunk) => {
      const lines = chunk.split("\n").filter((line) => line.trim() !== "");
      const [first, ...rest] = lines;
      if (first !== undefined && /^#{1,3}\s/.test(first) && rest.length > 0) {
        return [[first], rest];
      }
      return lines.length === 0 ? [] : [lines];
    })
    .map(blockOf);

const drawn: { [K in Block["kind"]]: (block: Extract<Block, { kind: K }>) => Child } = {
  heading: ({ level, text }) =>
    level === 1 ? (
      <h2>{inline(text)}</h2>
    ) : level === 2 ? (
      <h3>{inline(text)}</h3>
    ) : (
      <h4>{inline(text)}</h4>
    ),
  list: ({ ordered, items }) => {
    const children = items.map((item) => <li>{inline(item)}</li>);
    return ordered ? <ol>{children}</ol> : <ul>{children}</ul>;
  },
  quote: ({ text }) => <p class="notice">{inline(text)}</p>,
  paragraph: ({ text }) => <p>{inline(text)}</p>,
};

/** A portal file's body, as the page's prose. */
export function Prose({ text }: { text: string }) {
  return (
    <div class="prose">
      {blocksOf(text).map((block) => (drawn[block.kind] as (b: Block) => Child)(block))}
    </div>
  );
}
