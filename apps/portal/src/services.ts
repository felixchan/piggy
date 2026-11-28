import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { type Log, sha256 } from "@piggy/core";
import { type Database, emails, type ProjectWork, portal } from "@piggy/db";
import { type Keyring, type ReadReference, readReference } from "@piggy/secrets";
import { type CreatorAuth, creatorAuth, LINK_MINUTES } from "./auth.ts";
import type { PortalFiles } from "./files.ts";

/** The portal's own stylesheet: every value one of the theme's variables. */
export const portalCss = readFileSync(new URL("./portal.css", import.meta.url), "utf8");

/** What the portal's routes are given. Tests hand in their own; `main.ts` the real ones. */
export interface PortalServices {
  db: Database;
  /** Asks the worker for a project's work now: the email, the payout provider's invite, the offers. */
  wake: (work: ProjectWork, projectId: string) => Promise<void>;
  /** Reads an invitation's signed reference, under `PIGGY_SECRET_KEY`. */
  references: { read: (token: string) => ReadReference | undefined };
  /** The creators' sign-in for a creators' host, made once per host. */
  authFor: (host: string) => CreatorAuth;
  files: PortalFiles;
  /** A network's key for the limits: a keyed hash of its address, never the address. */
  networkOf: (address: string) => string;
  /** `PIGGY_ALLOW_DRAFT_AGREEMENT`: true on the Mac, never on the box. */
  allowDraftAgreement: boolean;
  /** `PIGGY_TIMEZONE`, the owner's zone: the day payday falls on. */
  zone: string;
  log: Log;
  now: () => Date;
}

/**
 * **The portal's services:** the database through the same queries as the
 * api, never the api over HTTP; the queue's wake; the signed references
 * and the network's hash under the same keyring; and one creators' auth
 * per creators' host, whose sign-in link is written as the app's email,
 * once per link, and the worker woken to send it.
 */
export const portalServices = ({
  db,
  wake,
  keyring,
  secret,
  files,
  allowDraftAgreement,
  zone,
  log,
  now = () => new Date(),
}: Omit<PortalServices, "references" | "authFor" | "networkOf" | "now"> & {
  keyring: Keyring;
  /** `BETTER_AUTH_SECRET`: the creators' own is derived from it. */
  secret: string;
  now?: () => Date;
}): PortalServices => {
  const auths = new Map<string, CreatorAuth>();
  const networkKey = createHmac("sha256", keyring.keys.get(keyring.current) ?? Buffer.alloc(32))
    .update("piggy-portal/network")
    .digest();
  const sendLink =
    (host: string) => async (link: { email: string; url: string; token: string }) => {
      const site = await portal.projectAt(db, host);
      if (!site) return;
      await emails.write(db, {
        project: site.project,
        kind: "sign_in",
        ref: await sha256(link.token),
        creatorId: null,
        to: link.email,
        data: { app: site.project.name, link: link.url, minutes: LINK_MINUTES },
      });
      await wake("emailsSend", site.project.id);
    };
  return {
    db,
    wake,
    zone,
    references: { read: (token) => readReference(keyring, token) },
    authFor: (host) => {
      let auth = auths.get(host);
      if (!auth) {
        auth = creatorAuth(db, host, secret, sendLink(host));
        auths.set(host, auth);
      }
      return auth;
    },
    files,
    networkOf: (address) => createHmac("sha256", networkKey).update(address).digest("hex"),
    allowDraftAgreement,
    log,
    now,
  };
};
