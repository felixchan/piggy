# Security

## Reporting a vulnerability

Report it through GitHub's private vulnerability reporting: on the
repository's **Security** tab, choose **Report a vulnerability**. Never
open a public issue for one. Say what is affected, how to reproduce it,
and what an attacker could do with it.

Reports are acknowledged and fixed in the latest commit on `main`; Piggy
has no release branches.

## In scope

- **Sealed connection secrets.** Every connection's keys are sealed at rest
  with AES-256-GCM under `PIGGY_SECRET_KEY`, bound to the connection they
  belong to, and opened only in `@piggy/connections`. A way to read a
  secret unsealed, to open one under another connection, or to get one into
  a log, a response or the console is in scope.
- **The MCP door's keys and scopes.** An agent's key is shown once and
  stored only as its hash. Each key is held to its scopes and its daily
  caps, and anything with a consequence waits as a proposal for the owner.
  A way past a scope, a cap or the proposals is in scope.
- **The portal's sign-in.** Creators sign in to the portal by an emailed
  link. A way to sign in as another creator, to see another creator's
  statements or payouts, or to sign an agreement for someone else is in
  scope.
- **The owner's two-factor.** Where it is required, every console page but
  Settings waits until the owner turns two-factor on. A way around it, or
  around the owner's sign-in, is in scope.

## Out of scope

- A deployment's own server, network and settings, and anything that needs
  the owner's `.env.local` or database already in hand.
- The services Piggy connects to: report their problems to them.
- Rate limits of the outside services Piggy reads.
