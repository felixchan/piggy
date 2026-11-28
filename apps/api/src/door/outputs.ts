import { ProjectContext, RunStatus, RunTrigger } from "@piggy/core";
import {
  CreatorPlatform,
  CreatorStage,
  codeStatuses,
  dealStatuses,
  FreePeriod,
  holdReasonKeys,
  programOfferStatuses,
} from "@piggy/creators";
import { ProposalStatus, scopeKeys, TaskStatus } from "@piggy/door";
import {
  messageAuthors,
  messageDirections,
  messageKindKeys,
  messageStatuses,
  replyClassKeys,
  threadStatuses,
  withoutUnsubscribeLinks,
} from "@piggy/outreach";
import { z } from "zod";

/**
 * What the door sends back, as JSON: each a zod object the call's output is
 * parsed through, so a field not named here never leaves Piggy.
 */

/** A moment: a Date in Piggy, its ISO text on the way out. */
const Time = z.codec(z.date(), z.string(), {
  decode: (date) => date.toISOString(),
  encode: (text) => new Date(text),
});

export const ProjectOut = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  context: ProjectContext,
});

export const RunOut = z.object({
  id: z.string(),
  toolId: z.string(),
  toolVersion: z.number(),
  status: RunStatus,
  trigger: RunTrigger,
  projectId: z.string().nullable(),
  input: z.unknown(),
  queuedAt: Time,
  startedAt: Time.nullable(),
  finishedAt: Time.nullable(),
});

/** A run with what it found, or why it failed. */
export const RunWithOutputOut = RunOut.extend({
  output: z.unknown(),
  error: z.string().nullable(),
});

export const ProposalOut = z.object({
  id: z.string(),
  kind: z.string(),
  projectId: z.string().nullable(),
  summary: z.string(),
  payload: z.unknown(),
  status: ProposalStatus,
  note: z.string(),
  createdAt: Time,
  expiresAt: Time,
  decidedAt: Time.nullable(),
  ref: z.string().nullable(),
  error: z.string().nullable(),
});

export const TaskOut = z.object({
  id: z.string(),
  kind: z.string(),
  projectId: z.string().nullable(),
  title: z.string(),
  body: z.string(),
  payload: z.record(z.string(), z.unknown()),
  status: TaskStatus,
  claimedAt: Time.nullable(),
  result: z.string().nullable(),
  /** Why the last agent to hold it gave it back. */
  releasedReason: z.string().nullable(),
  dueAt: Time.nullable(),
  createdAt: Time,
});

export const ScopeOut = z.enum(scopeKeys);

const Money = z.number().int();

export const ChannelOut = z.object({
  id: z.string(),
  platform: CreatorPlatform,
  handle: z.string(),
  url: z.string(),
  followers: z.number().nullable(),
  engagement: z.number().nullable(),
  audienceCountries: z.array(z.string()),
  measuredAt: Time.nullable(),
});

export const MeasurementOut = z.object({
  id: z.string(),
  channelId: z.string(),
  followers: z.number(),
  engagement: z.number().nullable(),
  audienceCountries: z.array(z.string()),
  measuredAt: Time,
});

/** A creator as an agent reads them: never a subscriber, never a code. */
export const CreatorOut = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  country: z.string(),
  stage: CreatorStage,
  word: z.string().nullable(),
  emailSourceUrl: z.string().nullable(),
  emailFoundAt: Time.nullable(),
  createdAt: Time,
  archivedAt: Time.nullable(),
});

export const NoteOut = z.object({ id: z.string(), body: z.string(), createdAt: Time });

export const DealOut = z.object({
  id: z.string(),
  /** The currency `feeCents` is in: the project's. */
  currency: z.string(),
  shareBps: z.number(),
  windowMonths: z.number(),
  freePeriod: FreePeriod,
  feeCents: Money.nullable(),
  status: z.enum(dealStatuses),
  approvedAt: Time,
  acceptedAt: Time.nullable(),
  endedAt: Time.nullable(),
});

/** A creator's code, as an agent reads it: its state, and why it waits while it does. */
export const CodeOut = z.object({
  id: z.string(),
  word: z.string().nullable(),
  status: z.enum(codeStatuses),
  waits: z.string().nullable(),
});

/** One of an agent's deals, as `deals.status` reads it: its creator, its status, its code's; never its money. */
export const DealStatusOut = z.object({
  id: z.string(),
  creatorId: z.string(),
  creatorName: z.string(),
  word: z.string().nullable(),
  status: z.enum(dealStatuses),
  approvedAt: Time,
  endedAt: Time.nullable(),
  codeStatus: z.enum(codeStatuses).nullable(),
});

/** What a creator has brought: counts only, never a subscriber. */
export const CreatorCountsOut = z.object({
  redemptions: z.number(),
  trials: z.number(),
  paying: z.number(),
  earnedCents: Money,
  /** The currency `earnedCents` is in: the project's. */
  currency: z.string(),
});

export const CreatorListedOut = CreatorOut.extend({
  channels: z.array(ChannelOut),
  dealStatus: z.enum(dealStatuses).nullable(),
  codeStatus: z.enum(codeStatuses).nullable(),
  counts: CreatorCountsOut,
});

export const PostOut = z.object({
  id: z.string(),
  creatorId: z.string(),
  url: z.string(),
  platform: CreatorPlatform,
  postedOn: z.string(),
  createdAt: Time,
});

export const PostCheckOut = z.object({
  id: z.string(),
  postId: z.string(),
  disclosed: z.boolean(),
  claimsOk: z.boolean(),
  note: z.string(),
  evidenceUrl: z.string().nullable(),
  checkedAt: Time,
});

export const HoldOut = z.object({
  id: z.string(),
  reason: z.enum(holdReasonKeys),
  ref: z.string().nullable(),
  openedAt: Time,
  closedAt: Time.nullable(),
});

/** The program as an agent pitches from it: the menu, the territories, and its offer's state. */
export const ProgramOut = z.object({
  enabled: z.boolean(),
  /** The currency the menu's fees are in: the project's. */
  currency: z.string(),
  menu: z.object({
    shareBps: z.number(),
    windowMonths: z.number(),
    freePeriod: FreePeriod,
    feeMenuCents: z.array(Money),
  }),
  territories: z.array(z.string()),
  androidOfferTag: z.string().nullable(),
  offer: z.object({
    status: z.enum(["waiting", ...programOfferStatuses]),
    waits: z.string().nullable(),
  }),
});

// ── Outreach ─────────────────────────────────────────────────────────────

/** A message's text as an agent reads it: every unsubscribe link hidden. */
const AgentBody = z.codec(z.string(), z.string(), {
  decode: withoutUnsubscribeLinks,
  encode: (text) => text,
});

/**
 * A message of a thread, as sent or received: Piggy's whole text, never
 * Gmail's raw, with "[unsubscribe link]" where a link was, so no agent can
 * unsubscribe anyone.
 */
export const MessageOut = z.object({
  id: z.string(),
  direction: z.enum(messageDirections),
  author: z.enum(messageAuthors),
  kind: z.enum(messageKindKeys).nullable(),
  subject: z.string(),
  body: AgentBody,
  status: z.enum(messageStatuses),
  scheduledFor: Time.nullable(),
  sentAt: Time.nullable(),
  error: z.string().nullable(),
  class: z.enum(replyClassKeys).nullable(),
  createdAt: Time,
});

export const ThreadOut = z.object({
  id: z.string(),
  creatorId: z.string(),
  subject: z.string(),
  status: z.enum(threadStatuses),
  createdAt: Time,
});

/** One file of a project's playbook. */
export const PlaybookFileOut = z.object({
  file: z.string(),
  uri: z.string(),
  title: z.string(),
});

// ── numbers.read and changes.list, whole ────────────────

/** A rate with what it was made of. */
const RatioOut = z.object({
  numerator: z.number(),
  denominator: z.number(),
  value: z.number().nullable(),
  tooFew: z.boolean(),
});

const Basis = z.enum(["facts", "events", "charts"]);

/** A number, how it was made, the source it reads, and its definition's key. */
const figure = <V extends z.ZodType>(value: V) =>
  z.object({ value, basis: Basis, source: z.string().nullable(), definition: z.string() });

const DayWindow = z.object({ from: z.string(), until: z.string() });

export const NumbersOut = z.object({
  /** The currency every amount in it is in: the project's. */
  currency: z.string(),
  window: DayWindow,
  asOf: Time,
  includeSandbox: z.boolean(),
  funnel: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      count: z.number().nullable(),
      fromPrevious: RatioOut.nullable(),
      basis: Basis,
      source: z.string().nullable(),
      definition: z.string().nullable(),
      rateDefinition: z.string().nullable(),
    }),
  ),
  subscriptions: z.object({
    asOf: Time,
    active: figure(z.number().nullable()),
    activeTrials: figure(z.number().nullable()),
    mrr: figure(z.number().nullable()),
    unpriced: z.number().nullable(),
    churn: figure(RatioOut.nullable()),
    arpu: figure(RatioOut.nullable()),
    ltvEstimate: figure(
      z
        .object({
          kind: z.literal("estimate"),
          value: z.number().nullable(),
          arpu: RatioOut,
          churn: RatioOut,
          tooFew: z.boolean(),
        })
        .nullable(),
    ),
  }),
  cohorts: z.union([
    z.object({
      grain: z.string(),
      from: z.string(),
      held: z.literal(true),
      cohorts: z.array(
        z.object({
          cohort: z.string(),
          size: z.number(),
          conversion: RatioOut,
          periods: z.array(
            z.object({
              period: z.number(),
              subscribed: RatioOut,
              revenuePerMember: RatioOut,
            }),
          ),
        }),
      ),
    }),
    z.object({
      grain: z.string(),
      from: z.string(),
      held: z.literal(false),
      waitsFor: z.array(z.object({ source: z.string(), title: z.string() })),
    }),
  ]),
  campaigns: z.array(
    z.object({
      campaign: z.string(),
      pageViews: z.number().nullable(),
      downloads: z.number().nullable(),
      downloadsPerView: RatioOut.nullable(),
    }),
  ),
  campaignsSource: z.string().nullable(),
  minReadable: z.number(),
  definitions: z.record(z.string(), z.object({ title: z.string(), sentence: z.string() })),
  freshness: z.array(
    z.object({
      source: z.string(),
      title: z.string(),
      lastImport: z
        .object({ finishedAt: Time.nullable(), windowFrom: z.string(), windowUntil: z.string() })
        .nullable(),
      through: z.string().nullable(),
      missing: z.array(z.string()),
    }),
  ),
});

const SideOut = z.object({
  from: z.string(),
  until: z.string(),
  days: z.number(),
  daysWithData: z.number(),
  rate: RatioOut.nullable(),
});

const Filter = z.object({ dim: z.string(), value: z.string() }).nullable();

export const ChangeOut = z.object({
  id: z.string(),
  projectId: z.string(),
  day: z.string(),
  kind: z.string(),
  title: z.string(),
  note: z.string(),
  ref: z.string().nullable(),
  createdAt: Time,
  experiments: z.array(
    z.object({
      id: z.string(),
      changeId: z.string(),
      question: z.string(),
      rate: z.string(),
      days: z.number(),
      settle: z.number(),
      filter: Filter,
      createdAt: Time,
      result: z.object({
        rate: z.string(),
        filter: Filter,
        basis: Basis,
        before: SideOut,
        after: SideOut,
        settle: DayWindow.nullable(),
        difference: z.number().nullable(),
        interval: z.object({ low: z.number(), high: z.number() }).nullable(),
        verdict: z.string(),
        reason: z.string(),
        others: z.array(
          z.object({
            id: z.string(),
            day: z.string(),
            kind: z.string(),
            title: z.string(),
            during: z.string(),
          }),
        ),
        caveat: z.string(),
      }),
    }),
  ),
});
