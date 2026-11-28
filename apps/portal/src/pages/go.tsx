import type { Child } from "hono/jsx";
import type { Device } from "../device.ts";
import { TERMS_PATH } from "../terms.ts";
import { type Frame, Heading, Layout, Qr } from "./layout.tsx";
import { Prose } from "./prose.tsx";

/** Apple's required words, and the link to the full terms: on every code page, live or not. */
function Terms({ lines }: { lines: readonly string[] }) {
  return (
    <section class="terms" aria-label="The offer's terms">
      <ul>
        {lines.map((line) => (
          <li>{line}</li>
        ))}
      </ul>
      <p>
        <a href={TERMS_PATH}>The offer's full terms</a>
      </p>
    </section>
  );
}

/** The creator's word, set large in plain text: what is typed wherever a link fails. */
function Word({ word, label = "The code" }: { word: string; label?: string }) {
  return (
    <div class="word">
      <p class="label">{label}</p>
      <p class="code">{word}</p>
    </div>
  );
}

/** What the one button does, by the phone: each device a row the route fills in. */
export type CodeAction =
  | { device: "ios"; href: string | null }
  | { device: "android"; href: string | null }
  | { device: "computer"; pageUrl: string };

export interface CodePageProps {
  frame: Frame;
  creatorName: string;
  word: string;
  /** The offer as the program states it: "1 month of Tidewise free". */
  offer: string;
  /** Who the offer is for: new subscribers. */
  who: string;
  /** The button, by the phone; null when no offer is live. */
  action: CodeAction | null;
  /** Said plainly when no offer is live: "This offer has ended." */
  notLive: string | null;
  terms: readonly string[];
}

const actions: {
  [D in Device]: (action: Extract<CodeAction, { device: D }>, word: string) => Child;
} = {
  ios: ({ href }, word) =>
    href === null ? (
      <p class="small">
        Open the App Store, tap your picture, then Redeem Gift Card or Code, and type {word}.
      </p>
    ) : (
      <div class="act">
        <a class="button" href={href}>
          Redeem in the App Store
        </a>
        <p class="small">It opens the App Store with {word} filled in.</p>
      </div>
    ),
  android: ({ href }, word) =>
    href === null ? (
      <p class="small">Get the app on Google Play, then type {word} in it.</p>
    ) : (
      <div class="act">
        <a class="button" href={href}>
          Get it on Google Play
        </a>
        <p class="small">Or type {word} in the app after you install it.</p>
      </div>
    ),
  computer: ({ pageUrl }) => (
    <div class="act act-qr">
      <Qr text={pageUrl} label="A QR code of this page, to open on your phone" />
      <p class="small">Scan it with your phone's camera to open this page there.</p>
    </div>
  ),
};

/**
 * **A creator's code page**: their name, the offer as the
 * program states it, one button that does what the phone needs, the
 * word in plain text always, and Apple's terms. With no offer live, it
 * says so, with no button.
 */
export function CodePage(props: CodePageProps) {
  const { frame, creatorName, word, offer, who, action, notLive, terms } = props;
  return (
    <Layout frame={frame} title={`${creatorName}'s code`}>
      <Heading label={`From ${creatorName}`} title={offer} lead={who} />
      {notLive === null && action !== null ? (
        (actions[action.device] as (a: CodeAction, w: string) => Child)(action, word)
      ) : (
        <p class="notice">{notLive}</p>
      )}
      <Word word={word} label={notLive === null ? "Or type the code" : "The code"} />
      <Terms lines={terms} />
    </Layout>
  );
}

/** The offer's full terms, from the project's file: a draft says so at its top. */
export function TermsPage({ frame, body }: { frame: Frame; body: string }) {
  return (
    <Layout frame={frame} title="The offer's terms">
      <Heading title="The offer's terms" />
      <Prose text={body} />
    </Layout>
  );
}

/** Nothing here: a word no creator has, or a page that isn't. */
export function NotFound({ frame }: { frame: Frame }) {
  return (
    <Layout frame={frame} title="Not found">
      <Heading
        title="There's no offer here"
        lead="Check the code: it is the word in the link you were given."
      />
    </Layout>
  );
}
