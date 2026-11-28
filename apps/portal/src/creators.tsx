import { payoutProviderOf } from "@piggy/connectors";
import { currencyOf } from "@piggy/core";
import {
  filled as fillIn,
  holdTitle,
  type InviteStatus,
  invitationOwner,
  paymentMethodOf,
  portalUrl,
  taxFormOf,
  taxFormRowOf,
  type Word,
  type WordProblem,
  wordChoice,
  wordProblems,
  wordsFrom,
} from "@piggy/creators";
import {
  type Creator,
  creators,
  type Deal,
  emails,
  money,
  payouts,
  portal,
  posts,
} from "@piggy/db";
import { heldBy, standing } from "@piggy/earnings";
import type { Context } from "hono";
import { Hono } from "hono";
import { agreementFields, filled, signable, signRefusal, textHash } from "./agreement.ts";
import { CREATOR_AUTH_PATH } from "./auth.ts";
import { frameOf } from "./frame.ts";
import type { SiteEnv } from "./go.tsx";
import {
  Agreement,
  CheckEmail,
  ChooseCode,
  CODE_CHECK_PATH,
  Home,
  type HomeView,
  NoCreator,
  SignIn,
  StatementPage,
} from "./pages/creators.tsx";
import { NotFound } from "./pages/go.tsx";
import type { PortalServices } from "./services.ts";
import type { Site } from "./site.ts";

/** How many sign-in links one address is sent in an hour, at most. */
const LINKS_AN_HOUR = 5;
const HOUR_MS = 3_600_000;

/** An address shown in part, so a page never tells it whole: m•••@example.com. */
export const masked = (email: string): string => {
  const [name = "", domain = ""] = email.split("@");
  return `${name.slice(0, 1)}•••@${domain}`;
};

/**
 * **What a creator sees of their set-up with the payout provider, each
 * invite status a row:** its sentence (`{provider}` its name), whether the
 * provider's page is the next step, whether a
 * fresh invite ("Change bank details") may be asked for now, and whether
 * signing makes one (none open, none complete).
 */
const payoutStates: Record<
  InviteStatus | "none",
  { line: string; setUp: boolean; canChange: boolean; signingInvites: boolean }
> = {
  none: {
    line: "Your payouts aren't set up yet.",
    setUp: false,
    canChange: true,
    signingInvites: true,
  },
  asked: {
    line: "Your link to {provider} is being made: it is here in a minute.",
    setUp: false,
    canChange: false,
    signingInvites: false,
  },
  created: {
    line: "{provider} is waiting for your bank details and your tax form.",
    setUp: true,
    canChange: false,
    signingInvites: false,
  },
  completed: {
    line: "Your payouts are set up with {provider}.",
    setUp: false,
    canChange: true,
    signingInvites: false,
  },
  expired: {
    line: "Your link to {provider} ran out.",
    setUp: false,
    canChange: true,
    signingInvites: true,
  },
  declined: {
    line: "You declined {provider}'s invite.",
    setUp: false,
    canChange: true,
    signingInvites: true,
  },
};

/** The first payday on or after a moment, on the owner's clock (`zone`): the program's day of a month. */
const nextPayday = (now: Date, payday: number, zone: string): Date => {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(now)
    .split("-")
    .map(Number) as [number, number, number];
  const monthsOn = day <= payday ? 0 : 1;
  return new Date(Date.UTC(year, month - 1 + monthsOn, payday, 15));
};

/**
 * **The creators' host**: sign-in by a link by email, in the
 * creators' own auth; the agreement, signed by typing a name; their code,
 * chosen by them; payouts set up through the payout provider's own page;
 * and the creator's home with their money, statements and rules. A page past sign-in is the signed-in person's
 * creator in this project, found by their email, with a running deal.
 */
export const creatorRoutes = (services: PortalServices) => {
  const { db, files, now, wake } = services;

  /** The signed-in person's creator here, with their running deal; or why there is none. */
  const signedIn = async (c: Context<SiteEnv>) => {
    const session = await services
      .authFor(c.env.site.host)
      .api.getSession({ headers: c.req.raw.headers });
    if (!session) return { out: true as const };
    const [found] = await portal.creatorsAt(db, c.env.site.project.id, session.user.email);
    return found ? { ...found, email: session.user.email } : { email: session.user.email };
  };

  /** A creator's agreement: its file, its text with their deal's numbers, and whether it may be signed. */
  const agreementOf = (site: Site, creator: Creator, deal: Deal) => {
    const version = site.program.agreementVersion;
    const doc = version === null ? undefined : files.agreement(site.project.slug, version);
    if (version === null || !doc) return undefined;
    const text = filled(
      doc,
      agreementFields(
        site.project.name,
        creator.name,
        deal,
        site.program,
        currencyOf(site.project.context),
      ),
    );
    return { version, doc, text, signable: signable[doc.status](services.allowDraftAgreement) };
  };

  /** Whether a word is any creator's in the project, ever: what a choice is refused for. */
  const takenIn = async (site: Site, word: string) => creators.wordTaken(db, site.project.id, word);

  /** A word typed, checked: the right shape, and no creator's here, ever. */
  const choiceOf = (site: Site, text: string) => wordChoice(text, (word) => takenIn(site, word));

  /**
   * A word kept as the creator's, or the problem: the unique index decides
   * between two who save the same word at once, and the first keeps it.
   */
  const keep = async (site: Site, creator: Creator, text: string): Promise<WordProblem | null> => {
    const choice = await choiceOf(site, text);
    if ("problem" in choice) return choice.problem;
    return (await creators.chooseWord(db, creator.id, choice.word)) === "taken" ? "taken" : null;
  };

  /** The first free word made from the creator's handle (or their name): what the chooser starts from. */
  const suggestionOf = async (site: Site, creator: Creator): Promise<Word> => {
    const [channel] = await creators.channels(db, [creator.id]);
    for (const word of wordsFrom(channel?.handle ?? creator.name)) {
      if (!(await takenIn(site, word))) return word;
    }
    throw new Error("no word left");
  };

  /** A creator's home, all of it, read through the same queries as the api. */
  const homeOf = async (site: Site, creator: Creator, deal: Deal): Promise<HomeView> => {
    const at = now();
    const [counts, lines, holds, [payee], rows, signed] = await Promise.all([
      money.counts(db, site.project.id, [creator.id]),
      money.lines(db, [creator.id]),
      posts.holds(db, [creator.id]),
      payouts.payees(db, [creator.id]),
      payouts.ofCreators(db, [creator.id]),
      portal.acceptance(db, deal.id),
    ]);
    const statements = await payouts.statements(
      db,
      rows.map((row) => row.id),
    );
    const sums = standing(lines, { asOf: at, held: heldBy(holds) });
    const state = payoutStates[payee?.inviteStatus ?? "none"];
    const provider = payoutProviderOf(site.program).declaration;
    const method = payee?.paymentMethod ?? paymentMethodOf(provider, creator.country);
    const form = taxFormRowOf(provider, taxFormOf(provider, method)).title;
    return {
      name: creator.name,
      word: creator.word ?? "",
      currency: currencyOf(site.project.context),
      codePage:
        site.program.goHost === null || creator.word === null
          ? null
          : portalUrl(site.program.goHost, `/${creator.word.toLowerCase()}`),
      money: {
        redemptions: counts[0]?.redemptions ?? 0,
        trials: counts[0]?.trials ?? 0,
        paying: counts[0]?.paying ?? 0,
        earnedCents: sums.earnedCents,
        pendingCents: sums.pendingCents,
        heldCents: sums.heldCents,
        paidCents: sums.paidCents,
        holds: [...new Set(holds.map((hold) => holdTitle(hold.reason, provider)))],
        holdDays: site.program.holdDays,
        nextPayday: nextPayday(at, site.program.payday, services.zone),
      },
      statements: statements.map((s) => {
        const payout = rows.find((row) => row.id === s.payoutId);
        return {
          id: s.id,
          period: s.period,
          amountCents: s.amountCents,
          status:
            payout?.status === "sent"
              ? "Sent"
              : payout?.status === "failed"
                ? "Failed"
                : "On its way",
          sentAt: s.sentAt,
        };
      }),
      payouts: {
        line: fillIn(state.line, { provider: provider.title }),
        setUp: state.setUp ? (payee?.onboardingUrl ?? null) : null,
        canChange: state.canChange,
        provider: provider.title,
        taxForm: payee?.taxFormOnFileAt
          ? `a ${form}, on file with ${provider.title}`
          : `a ${form}, which ${provider.title} asks for when you set up`,
      },
      signed: {
        at: signed?.acceptedAt ?? deal.acceptedAt ?? at,
        version: signed?.version ?? "",
      },
      rules: files.rules(site.project.slug)?.body ?? null,
    };
  };

  /**
   * Asks for a creator's invite to the payout provider, shown here and
   * never emailed by it (`sendEmail: false`), and wakes the worker to make it.
   */
  const askInvite = async (site: Site, creator: Creator) => {
    const provider = payoutProviderOf(site.program).declaration;
    await payouts.ask(db, creator.id, paymentMethodOf(provider, creator.country), {
      sendEmail: false,
    });
    await wake("payeesSync", site.project.id);
  };

  /** Asks Better Auth for a link to an address that may sign in here: written as the app's email. */
  const sendLink = async (c: Context<SiteEnv>, email: string) => {
    const site = c.env.site;
    const may = (await portal.creatorsAt(db, site.project.id, email)).length > 0;
    const recent = await emails.sentSince(
      db,
      "sign_in",
      email,
      new Date(now().getTime() - HOUR_MS),
    );
    if (!may || recent >= LINKS_AN_HOUR) {
      services.log("sign-in link not sent", {
        projectId: site.project.id,
        reason: may ? "limit" : "no creator",
      });
      return;
    }
    await services.authFor(site.host).api.signInMagicLink({
      body: { email, callbackURL: "/" },
      headers: c.req.raw.headers,
    });
  };

  return new Hono<SiteEnv>()
    .on(["GET", "POST"], `${CREATOR_AUTH_PATH}/*`, (c) =>
      services.authFor(c.env.site.host).handler(c.req.raw),
    )
    .get("/i/:token", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const token = c.req.param("token");
      const read = services.references.read(token);
      if (!read?.signedFor(invitationOwner(site.project.id))) {
        return c.html(<NotFound frame={frame} />, 404);
      }
      const invited = await invitedBy(read.id);
      if (!invited) return c.html(<SignIn frame={frame} invitation={null} problem={null} />);
      return c.html(
        <SignIn
          frame={frame}
          invitation={{ token, masked: masked(invited.email), name: invited.creator.name }}
          problem={null}
        />,
      );
    })
    .get("/sign-in", (c) =>
      c.html(<SignIn frame={frameOf(services, c.env.site)} invitation={null} problem={null} />),
    )
    .post("/sign-in", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const body = await c.req.parseBody();
      const token = typeof body.invitation === "string" ? body.invitation : null;
      const read = token === null ? undefined : services.references.read(token);
      const invited =
        read?.signedFor(invitationOwner(site.project.id)) === true
          ? await invitedBy(read.id)
          : undefined;
      const typed = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const email = invited?.email ?? typed;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return c.html(
          <SignIn
            frame={frame}
            invitation={null}
            problem="Type the email your deal was made with."
          />,
          400,
        );
      }
      await sendLink(c, email);
      return c.html(<CheckEmail frame={frame} masked={masked(email)} />);
    })
    .post("/sign-out", async (c) => {
      const response = await services.authFor(c.env.site.host).api.signOut({
        headers: c.req.raw.headers,
        asResponse: true,
      });
      const out = c.redirect("/sign-in", 303);
      for (const cookie of response.headers.getSetCookie())
        out.headers.append("set-cookie", cookie);
      return out;
    })
    .get("/", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.html(<NoCreator frame={frame} email={who.email} />);
      if (who.deal.acceptedAt === null) return c.redirect("/agreement", 303);
      if (who.creator.word === null) return c.redirect("/code", 303);
      const notice =
        c.req.query("chosen") === "1"
          ? `Your code is ${who.creator.word}. Set up your payouts next.`
          : null;
      return c.html(
        <Home frame={frame} view={await homeOf(site, who.creator, who.deal)} notice={notice} />,
      );
    })
    .get("/agreement", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.html(<NoCreator frame={frame} email={who.email} />);
      const agreement = agreementOf(site, who.creator, who.deal);
      if (!agreement) return c.html(<NotFound frame={frame} />, 404);
      return c.html(
        <Agreement
          frame={frame}
          version={agreement.version}
          draft={agreement.doc.status === "draft"}
          signable={agreement.signable && who.deal.acceptedAt === null}
          text={agreement.text}
          problem={null}
          name={who.creator.name}
        />,
      );
    })
    .post("/agreement", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.html(<NoCreator frame={frame} email={who.email} />);
      const agreement = agreementOf(site, who.creator, who.deal);
      if (!agreement) return c.html(<NotFound frame={frame} />, 404);
      if (who.deal.acceptedAt !== null) return c.redirect("/", 303);
      const body = await c.req.parseBody();
      const typedName = typeof body.name === "string" ? body.name.trim() : "";
      const refused = signRefusal(agreement.doc.status, services.allowDraftAgreement, {
        agreed: body.agree === "yes",
        typedName,
      });
      if (refused !== null) {
        return c.html(
          <Agreement
            frame={frame}
            version={agreement.version}
            draft={agreement.doc.status === "draft"}
            signable={agreement.signable}
            text={agreement.text}
            problem={refused}
            name={typedName || who.creator.name}
          />,
          agreement.signable ? 400 : 403,
        );
      }
      const hash = await textHash(agreement.text);
      const [payee] = await payouts.payees(db, [who.creator.id]);
      const accepted = await db.transaction((tx) =>
        portal.accept(tx, {
          dealId: who.deal.id,
          creatorId: who.creator.id,
          version: agreement.version,
          textHash: hash,
          typedName,
          at: now(),
        }),
      );
      if (accepted) {
        services.log("agreement signed", { projectId: site.project.id, dealId: who.deal.id });
        // Signing makes the creator's invite to the provider, unless one is open or complete already.
        if (payoutStates[payee?.inviteStatus ?? "none"].signingInvites) {
          await askInvite(site, who.creator);
        }
        // Their code waited for the signature: the worker makes it now.
        await wake("codesMake", site.project.id);
      }
      return c.redirect("/code?signed=1", 303);
    })
    .get("/code", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.html(<NoCreator frame={frame} email={who.email} />);
      if (who.deal.acceptedAt === null) return c.redirect("/agreement", 303);
      if (who.creator.word !== null) return c.redirect("/", 303);
      return c.html(
        <ChooseCode
          frame={frame}
          word={await suggestionOf(site, who.creator)}
          problem={null}
          notice={c.req.query("signed") === "1" ? "Signed. Thank you: now choose your code." : null}
        />,
      );
    })
    .get(CODE_CHECK_PATH, async (c) => {
      c.header("cache-control", "no-store");
      const who = await signedIn(c);
      if (!("creator" in who)) return c.json({ error: "sign in first" as const }, 401);
      const choice = await choiceOf(c.env.site, c.req.query("word") ?? "");
      return "word" in choice
        ? c.json({ free: true as const, word: choice.word })
        : c.json({ free: false as const, problem: wordProblems[choice.problem] });
    })
    .post("/code", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.html(<NoCreator frame={frame} email={who.email} />);
      if (who.deal.acceptedAt === null) return c.redirect("/agreement", 303);
      if (who.creator.word !== null) return c.redirect("/", 303);
      const body = await c.req.parseBody();
      const typed = typeof body.word === "string" ? body.word : "";
      const problem = await keep(site, who.creator, typed);
      if (problem !== null) {
        return c.html(
          <ChooseCode frame={frame} word={typed} problem={wordProblems[problem]} notice={null} />,
          409,
        );
      }
      services.log("code chosen", { projectId: site.project.id, creatorId: who.creator.id });
      // Their code waited for the word: the worker makes it now.
      await wake("codesMake", site.project.id);
      return c.redirect("/?chosen=1", 303);
    })
    .post("/payouts/bank", async (c) => {
      const { site } = c.env;
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.redirect("/", 303);
      const [payee] = await payouts.payees(db, [who.creator.id]);
      if (payoutStates[payee?.inviteStatus ?? "none"].canChange) await askInvite(site, who.creator);
      return c.redirect("/", 303);
    })
    .get("/statements/:id", async (c) => {
      const { site } = c.env;
      const frame = frameOf(services, site);
      const who = await signedIn(c);
      if ("out" in who) return c.redirect("/sign-in", 303);
      if (!("creator" in who)) return c.html(<NoCreator frame={frame} email={who.email} />);
      const rows = await payouts.ofCreators(db, [who.creator.id]);
      const [statement] = (
        await payouts.statements(
          db,
          rows.map((row) => row.id),
        )
      ).filter((s) => s.id === c.req.param("id"));
      const payout = rows.find((row) => row.id === statement?.payoutId);
      if (!statement || !payout) return c.html(<NotFound frame={frame} />, 404);
      return c.html(
        <StatementPage
          frame={frame}
          statement={{
            ...statement,
            currency: currencyOf(c.env.site.project.context),
            status: payout.status,
            error: payout.error,
          }}
        />,
      );
    });

  /** The creator an invitation's deal is for, at the email on their record. */
  async function invitedBy(dealId: string) {
    const [row] = await portal.dealWithCreator(db, dealId);
    if (!row?.creator.email || row.deal.status === "ended") return undefined;
    return { creator: row.creator, deal: row.deal, email: row.creator.email };
  }
};
