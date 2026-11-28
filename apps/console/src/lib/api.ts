import type { AppType } from "@piggy/api";
import { DetailedError, hc, type InferResponseType, parseResponse } from "hono/client";

/** The api, typed end to end from its own routes: no code generation. */
export const api = hc<AppType>("/").api;

/** The body of a response, or a thrown `DetailedError` carrying the status and body. */
export const read = parseResponse;

export type Run = InferResponseType<(typeof api.runs)[":id"]["$get"], 200>["run"];
export type Project = InferResponseType<(typeof api.projects)[":slug"]["$get"], 200>["project"];
export type Watch = InferResponseType<(typeof api.watches)[":id"]["$get"], 200>["watch"];
export type WatchListed = InferResponseType<typeof api.watches.$get, 200>["watches"][number];
export type Firing = InferResponseType<(typeof api.watches)[":id"]["$get"], 200>["firings"][number];
export type ToolInfo = InferResponseType<typeof api.tools.$get, 200>["tools"][number];
export type ConnectionInfo = InferResponseType<
  (typeof api.projects)[":slug"]["connections"]["$get"],
  200
>["connections"][number];
export type FailingConnection = InferResponseType<
  typeof api.connections.failing.$get,
  200
>["connections"][number];
export type Board = InferResponseType<(typeof api.projects)[":slug"]["board"]["$get"], 200>;
export type BoardRow = Board["rows"][number];
export type Candidate = Board["candidates"][number];
export type ListingPage = InferResponseType<
  (typeof api.projects)[":slug"]["listings"][":locale"]["$get"],
  200
>;
export type ListingVersion = ListingPage["versions"][number];
export type LinksPage = InferResponseType<(typeof api.projects)[":slug"]["links"]["$get"], 200>;
export type LinkInfo = LinksPage["links"][number];
export type LinkCount = InferResponseType<
  (typeof api.projects)[":slug"]["links"]["counts"]["$get"],
  200
>["counts"][number];
export type MomentsPage = InferResponseType<(typeof api.projects)[":slug"]["moments"]["$get"], 200>;
export type OwnDateInfo = MomentsPage["dates"][number];

/** A field the api refused, as its 400 names it: `input.country`, `inputs.2.term`. */
export interface Issue {
  field: string;
  message: string;
}

/** What a refusal's body may carry: the fields it named, or a sentence of why. */
interface Refusal {
  issues?: Issue[];
  error?: string;
  reason?: string;
}

const bodyOf = (error: unknown): Refusal | undefined =>
  error instanceof DetailedError
    ? (error.detail as { data?: Refusal } | undefined)?.data
    : undefined;

export const issuesOf = (error: unknown): Issue[] => bodyOf(error)?.issues ?? [];

/** The sentence a refusal gave, such as why an import can't run yet. */
export const reasonOf = (error: unknown): string | undefined => bodyOf(error)?.reason;

export const statusOf = (error: unknown): number | undefined =>
  error instanceof DetailedError ? error.statusCode : undefined;

/** The issues under one field, for the form control that holds it. */
export const issuesAt = (issues: readonly Issue[], field: string) =>
  issues.filter((issue) => issue.field === field || issue.field.startsWith(`${field}.`));
export type ChangesPage = InferResponseType<(typeof api.projects)[":slug"]["changes"]["$get"], 200>;
export type ChangeInfo = ChangesPage["changes"][number];
export type ExperimentInfo = ChangeInfo["experiments"][number];
export type Comparison = ExperimentInfo["result"];
export type ImportInfo = InferResponseType<
  (typeof api.projects)[":slug"]["imports"]["$get"],
  200
>["imports"][number];
export type Summary = InferResponseType<
  (typeof api.projects)[":slug"]["ledger"]["summary"]["$get"],
  200
>;
export type SeriesReply = InferResponseType<
  (typeof api.projects)[":slug"]["ledger"]["series"]["$get"],
  200
>["series"];
export type ProposalInfo = InferResponseType<typeof api.proposals.$get, 200>["proposals"][number];
export type AgentInfo = InferResponseType<typeof api.agents.$get, 200>["agents"][number];
export type AgentPage = InferResponseType<(typeof api.agents)[":name"]["$get"], 200>;
export type ActionInfo = AgentPage["actions"][number];
export type DoorInfo = InferResponseType<typeof api.door.$get, 200>;
export type Keyed = InferResponseType<typeof api.agents.$post, 201>;
export type TaskInfo = InferResponseType<typeof api.tasks.$get, 200>["tasks"][number];
export type CreatorListed = InferResponseType<
  (typeof api.projects)[":slug"]["creators"]["$get"],
  200
>["creators"][number];
export type CreatorPageInfo = InferResponseType<
  (typeof api.projects)[":slug"]["creators"][":id"]["$get"],
  200
>;
export type ProgramInfo = InferResponseType<
  (typeof api.projects)[":slug"]["creators"]["program"]["$get"],
  200
>;
export type OutreachPage = InferResponseType<
  (typeof api.projects)[":slug"]["outreach"]["$get"],
  200
>;
export type ThreadPageInfo = InferResponseType<
  (typeof api.projects)[":slug"]["outreach"]["threads"][":id"]["$get"],
  200
>;
export type PlansInfo = InferResponseType<
  (typeof api.projects)[":slug"]["creators"]["program"]["plans"]["$get"],
  200
>;
export type PayoutsPageInfo = InferResponseType<
  (typeof api.projects)[":slug"]["payouts"]["$get"],
  200
>;
