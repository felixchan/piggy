# @piggy/creators

The creator program, as data: what may happen to a creator, a deal and a
payout. It is pure, and depends on `@piggy/core` alone; the database, the
door, the worker and the api enforce what it says.

- `creators.ts`: **the program.** A project's creators and the stages they
  move through (`creatorStages`, `canMove`, `moveRefusal`), a creator's
  code word (`Word`), their platforms and channels, the deals the
  program's menu allows, the posts they make, and the program's settings
  (`programSettings`), its sending settings for outreach among them.
- `payouts.ts`: **paying creators what they earned**: a creator's invite
  to the payout provider, a payout's life, the monthly batch the owner
  approves, and the rough check of what the stores paid. Every day is the
  owner's, in the zone each function is given (`PIGGY_TIMEZONE`).
- `provider.ts`: **the payout provider's contract** (`PayoutProvider`): its
  declaration as data (each payment method by the payee's country, with
  its route and the tax form its invite collects; the tax forms, how long
  each stays valid and whether it carries the year-end form; the year-end
  form, its threshold and its words; the currencies it pays in) and the
  operations the worker asks of it. Mercury is the first, beside its
  connector (`@piggy/connector-mercury`'s `mercuryPayouts`); the registry
  lists them (`@piggy/connectors`' `payoutProviders`). Piggy never holds a
  bank detail or a tax id: the provider does.
- `portal.ts`: **the creators' portal's addresses** (`portalOrigin`,
  `portalUrl`, the invitation's owner and path): a program's host over
  HTTPS, a loopback host on the Mac over plain HTTP, so every link Piggy
  makes to the portal and the portal's own sign-in agree.
