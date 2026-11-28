import { formatCents } from "@piggy/core";
import type { Child } from "hono/jsx";
import { type Frame, Heading, Layout, Qr } from "./layout.tsx";
import { Prose } from "./prose.tsx";

/** A month as words: 2026-10 is October 2026. */
export const monthWords = (period: string): string =>
  new Date(`${period}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

/** A moment's day as words, in the creator's own reading: October 30, 2026. */
export const dayWords = (at: Date): string =>
  at.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

const SignOut = () => (
  <form method="post" action="/sign-out" class="nav">
    <button type="submit" class="link">
      Sign out
    </button>
  </form>
);

/** A form's one line of what went wrong, when something did. */
const Problem = ({ text }: { text: string | null }) =>
  text === null ? null : (
    <p class="problem" role="alert">
      {text}
    </p>
  );

/**
 * **Sign in**: a link by email, to the address on the
 * creator's record. Opened from an invitation, the address is the one
 * the invitation names, shown in part, and nothing is typed.
 */
export function SignIn({
  frame,
  invitation,
  problem,
}: {
  frame: Frame;
  /** The invitation's token and the address it names, shown in part. */
  invitation: { token: string; masked: string; name: string } | null;
  problem: string | null;
}) {
  return (
    <Layout frame={frame} title="Sign in">
      <Heading
        label="Creators"
        title={invitation ? `Welcome, ${invitation.name}` : "Sign in"}
        lead={
          invitation
            ? `We'll email a link to ${invitation.masked}: open it to sign in.`
            : "Type the email your deal was made with, and we'll send you a link to sign in."
        }
      />
      <Problem text={problem} />
      <form method="post" action="/sign-in" class="form">
        {invitation ? (
          <input type="hidden" name="invitation" value={invitation.token} />
        ) : (
          <label class="field">
            <span class="label">Email</span>
            <input type="email" name="email" required autocomplete="email" />
          </label>
        )}
        <button type="submit" class="button">
          Email me a link
        </button>
      </form>
      <p class="small">There's no password. The link works once, for 15 minutes.</p>
    </Layout>
  );
}

/** After asking: the same words whether or not the address is a creator's, so nothing is told. */
export function CheckEmail({ frame, masked }: { frame: Frame; masked: string }) {
  return (
    <Layout frame={frame} title="Check your email">
      <Heading
        label="Creators"
        title="Check your email"
        lead={`If ${masked} has a deal with ${frame.app}, a link to sign in is on its way. It works once, for 15 minutes.`}
      />
      <p>
        <a href="/sign-in">Send another</a>
      </p>
    </Layout>
  );
}

/** Signed in, at an address with no running deal here. */
export function NoCreator({ frame, email }: { frame: Frame; email: string }) {
  return (
    <Layout frame={frame} title="No deal here" nav={<SignOut />}>
      <Heading
        title="There's no deal at this address"
        lead={`${email} isn't the address of a creator with a deal with ${frame.app}. If yours changed, reply to the email that invited you.`}
      />
    </Layout>
  );
}

/**
 * **The agreement**: its text with the deal's numbers
 * filled in, "I agree", and the name typed. A draft says so, and on the
 * box it can't be signed.
 */
export function Agreement({
  frame,
  version,
  draft,
  signable,
  text,
  problem,
  name,
}: {
  frame: Frame;
  version: string;
  draft: boolean;
  signable: boolean;
  text: string;
  problem: string | null;
  name: string;
}) {
  return (
    <Layout frame={frame} title="Your agreement" nav={<SignOut />}>
      <Heading
        label={`Agreement ${version}`}
        title={`Your agreement with ${frame.app}`}
        lead="Read it through. Sign by ticking the box and typing your name."
      />
      {draft && (
        <p class="notice">
          This is a draft for a lawyer's review.
          {signable ? " It is signable here only for testing." : " It can't be signed yet."}
        </p>
      )}
      <article class="agreement">
        <Prose text={text} />
      </article>
      <Problem text={problem} />
      {signable && (
        <form method="post" action="/agreement" class="form">
          <label class="check">
            <input type="checkbox" name="agree" value="yes" required />
            <span>I agree</span>
          </label>
          <label class="field">
            <span class="label">Your full name</span>
            <input type="text" name="name" required autocomplete="name" value={name} />
          </label>
          <button type="submit" class="button">
            Sign the agreement
          </button>
        </form>
      )}
    </Layout>
  );
}

/** Where the code chooser's live check is served, and the script that asks it. */
export const CODE_CHECK_PATH = "/code/check";
export const CODE_SCRIPT_PATH = "/choose-code.js";

/**
 * **Choose your code**, after the agreement and before
 * payouts: the creator's word, like a username, prefilled with a
 * suggestion from their handle. The form works without script and answers
 * "taken" or "not the right shape" itself; with script, the word is checked
 * as it is typed.
 */
export function ChooseCode({
  frame,
  word,
  problem,
  notice,
}: {
  frame: Frame;
  word: string;
  problem: string | null;
  notice: string | null;
}) {
  return (
    <Layout frame={frame} title="Choose your code" nav={<SignOut />} script={CODE_SCRIPT_PATH}>
      <Heading
        label="Your code"
        title="Choose your code"
        lead="It's what your audience types to get the offer, on iPhone and Android. Like a username, it's yours for good: once kept, it can't be changed or used by anyone else."
      />
      {notice && <p class="notice">{notice}</p>}
      <Problem text={problem} />
      <form method="post" action="/code" class="form">
        <label class="field">
          <span class="label">Your code</span>
          <input
            type="text"
            name="word"
            required
            maxlength={20}
            pattern="[A-Za-z0-9]{1,20}"
            autocapitalize="characters"
            autocomplete="off"
            spellcheck={false}
            value={word}
            aria-describedby="word-rule word-check"
          />
        </label>
        <p class="small" id="word-rule">
          Letters and digits only, at most 20. People type it in capitals or not.
        </p>
        <p class="small" id="word-check" aria-live="polite" />
        <button type="submit" class="button">
          Keep this code
        </button>
      </form>
    </Layout>
  );
}

export interface HomeView {
  name: string;
  word: string;
  /** The program's currency: every amount below is in it. */
  currency: string;
  codePage: string | null;
  money: {
    redemptions: number;
    trials: number;
    paying: number;
    earnedCents: number;
    pendingCents: number;
    heldCents: number;
    paidCents: number;
    holds: readonly string[];
    holdDays: number;
    nextPayday: Date;
  };
  statements: readonly {
    id: string;
    period: string;
    amountCents: number;
    status: string;
    sentAt: Date | null;
  }[];
  payouts: {
    /** What the creator sees of their set-up with the payout provider, in a sentence. */
    line: string;
    /** The provider's own page, while the set-up is open. */
    setUp: string | null;
    /** Whether "Change bank details" may be asked for now. */
    canChange: boolean;
    /** The payout provider's name. */
    provider: string;
    taxForm: string;
  };
  signed: { at: Date; version: string };
  rules: string | null;
}

const Figure = ({ label, value, note }: { label: string; value: Child; note?: Child }) => (
  <div class="figure">
    <dt class="label">{label}</dt>
    <dd>
      <span class="value">{value}</span>
      {note && <span class="small">{note}</span>}
    </dd>
  </div>
);

/**
 * **A creator's home**: their code page and word, their
 * money from their standing, their statements, their payouts' set-up and
 * tax form, and the rules they work under.
 */
export function Home({
  frame,
  view,
  notice,
}: {
  frame: Frame;
  view: HomeView;
  notice: string | null;
}) {
  const { money } = view;
  const amount = (cents: number) => formatCents(cents, view.currency);
  return (
    <Layout frame={frame} title="Your page" nav={<SignOut />}>
      <Heading label="Creators" title={view.name} lead={`Your code is ${view.word}.`} />
      {notice && <p class="notice">{notice}</p>}

      {view.payouts.setUp && (
        <section class="panel" aria-label="Set up payouts">
          <h2>Set up payouts</h2>
          <p>
            Your earnings are paid through {view.payouts.provider}. Give your bank details and your
            tax form on {view.payouts.provider}'s own page: {frame.app} never sees them.
          </p>
          <a class="button" href={view.payouts.setUp}>
            Set up payouts
          </a>
        </section>
      )}

      <section aria-label="Your code page">
        <h2>Your code page</h2>
        {view.codePage === null ? (
          <p>Your code page isn't open yet.</p>
        ) : (
          <div class="share">
            <Qr text={view.codePage} label={`A QR code of ${view.codePage}`} />
            <div>
              <p>
                <a href={view.codePage}>{view.codePage.replace(/^https?:\/\//, "")}</a>
              </p>
              <p class="small">
                Link to it in your bio and your posts. Anyone can also type {view.word} in the App
                Store or in the app.
              </p>
            </div>
          </div>
        )}
      </section>

      <section aria-label="Your money">
        <h2>Your money</h2>
        <dl class="figures">
          <Figure label="Redemptions" value={money.redemptions} />
          <Figure label="Trials" value={money.trials} />
          <Figure label="Paying subscribers" value={money.paying} />
          <Figure label="Earned" value={amount(money.earnedCents)} />
          <Figure
            label="In the hold"
            value={amount(money.pendingCents)}
            note={`Each payment waits ${money.holdDays} days, for the stores' payments and refunds.`}
          />
          <Figure
            label="Held"
            value={amount(money.heldCents)}
            note={money.holds.length === 0 ? undefined : money.holds.join(". ")}
          />
          <Figure label="Paid" value={amount(money.paidCents)} />
          <Figure label="Next payday" value={dayWords(money.nextPayday)} />
        </dl>
      </section>

      <section aria-label="Statements">
        <h2>Statements</h2>
        {view.statements.length === 0 ? (
          <p>Your first statement comes with your first payout.</p>
        ) : (
          <ul class="rows">
            {view.statements.map((s) => (
              <li>
                <a href={`/statements/${s.id}`}>{monthWords(s.period)}</a>
                <span class="value">{amount(s.amountCents)}</span>
                <span class="small">{s.status}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Payouts">
        <h2>Payouts</h2>
        <p>{view.payouts.line}</p>
        <p class="small">Your tax form: {view.payouts.taxForm}.</p>
        {view.payouts.canChange && (
          <form method="post" action="/payouts/bank" class="form">
            <button type="submit" class="button quiet">
              Change bank details
            </button>
          </form>
        )}
      </section>

      {view.rules && (
        <section aria-label="Your rules">
          <h2>The rules you work under</h2>
          <Prose text={view.rules} />
        </section>
      )}

      <p class="small">
        You signed agreement {view.signed.version} on {dayWords(view.signed.at)}.{" "}
        <a href="/agreement">Read it again</a>
      </p>
    </Layout>
  );
}

/** One statement: a month's payout, summed, and where it went. */
export function StatementPage({
  frame,
  statement,
}: {
  frame: Frame;
  statement: {
    period: string;
    /** The program's currency. */
    currency: string;
    amountCents: number;
    paymentsCents: number;
    refundsCents: number;
    lines: number;
    status: string;
    sentAt: Date | null;
    error: string | null;
  };
}) {
  return (
    <Layout frame={frame} title={`Statement for ${monthWords(statement.period)}`} nav={<SignOut />}>
      <Heading
        label="Statement"
        title={monthWords(statement.period)}
        lead={statement.sentAt ? `Sent ${dayWords(statement.sentAt)}.` : statement.status}
      />
      {statement.error && <p class="notice">{statement.error}.</p>}
      <dl class="figures">
        <Figure
          label="From subscribers' payments"
          value={formatCents(statement.paymentsCents, statement.currency)}
        />
        <Figure
          label="Less refunds"
          value={formatCents(statement.refundsCents, statement.currency)}
        />
        <Figure label="Paid" value={formatCents(statement.amountCents, statement.currency)} />
        <Figure label="Lines" value={statement.lines} />
      </dl>
      <p>
        <a href="/">Back to your page</a>
      </p>
    </Layout>
  );
}
