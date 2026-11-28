import type { Tool } from "@piggy/core";
import type { ComponentType, ReactNode } from "react";
import type { Issue } from "../lib/api.ts";
import { inputLine } from "../lib/format.ts";

export interface InputFormProps<I> {
  /** What the chosen project filled in, through the tool's own `prefill`. */
  prefill: Partial<I>;
  pending: boolean;
  issues: readonly Issue[];
  onRun: (input: I) => void;
}

export interface WatchInputsFormProps<I> {
  prefill: Partial<I>;
  issues: readonly Issue[];
  /** Every input the watch runs at each firing. */
  onChange: (inputs: I[]) => void;
}

export interface ResultViewProps<O> {
  output: O;
  /** The latest earlier run with the same input, to show what moved. */
  previous: O | null;
  /**
   * Every succeeded run with the same input, newest first, this one among
   * them: up to 90. Null until it has loaded, and always for a view that
   * does not set `readsHistory`.
   */
  history: readonly O[] | null;
}

export interface RunSummaryProps<O> {
  /** Null until the run succeeds. */
  output: O | null;
}

/** What a tool's view module exports, typed by its tool. */
export interface TypedToolView<I, O> {
  InputForm: ComponentType<InputFormProps<I>>;
  WatchInputsForm: ComponentType<WatchInputsFormProps<I>>;
  ResultView: ComponentType<ResultViewProps<O>>;
  /** One line, for lists. */
  RunSummary: ComponentType<RunSummaryProps<O>>;
  /** Set when `ResultView` reads `history`: the run page fetches it only then. */
  readsHistory?: boolean;
  /** A run's input in one line, where the tool says it better than the shared `inputLine`. */
  inputLabel?: (input: I) => string;
}

/**
 * The same, as the pages hold it: values arrive as JSON, and each render
 * checks them with the tool's own schema before the view sees them.
 */
export interface ToolView {
  inputForm: (props: InputFormProps<unknown>) => ReactNode;
  watchInputsForm: (props: WatchInputsFormProps<unknown>) => ReactNode;
  result: (props: ResultViewProps<unknown>) => ReactNode;
  summary: (props: RunSummaryProps<unknown>) => ReactNode;
  readsHistory: boolean;
  /** A run's input in one line: the tool's own `inputLabel`, or the shared `inputLine`. */
  label: (input: unknown) => string;
}

/**
 * Binds a view module to its tool. Output from the api is parsed with the
 * tool's own schema; the prefill is the tool's own answer, passed through as
 * the tool typed it.
 */
export const defineToolView = <I, O>(tool: Tool<I, O>, view: TypedToolView<I, O>): ToolView => {
  const parse = (output: unknown) => (output === null ? null : tool.output.parse(output));
  return {
    inputForm: ({ prefill, ...props }) => (
      <view.InputForm {...props} prefill={prefill as Partial<I>} />
    ),
    watchInputsForm: ({ prefill, ...props }) => (
      <view.WatchInputsForm {...props} prefill={prefill as Partial<I>} />
    ),
    result: ({ output, previous, history }) => (
      <view.ResultView
        output={tool.output.parse(output)}
        previous={parse(previous)}
        history={history?.map((past) => tool.output.parse(past)) ?? null}
      />
    ),
    summary: ({ output }) => <view.RunSummary output={parse(output)} />,
    readsHistory: view.readsHistory ?? false,
    label: (input) =>
      view.inputLabel ? view.inputLabel(tool.input.parse(input)) : inputLine(input),
  };
};
