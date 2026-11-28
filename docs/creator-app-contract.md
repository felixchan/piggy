# Creators: what an app owes Piggy

> One page, for an app's makers. A creator's audience reaches the app
> through the creator's code page, `go.example.com/<word>`, which Piggy
> serves in the app's own look. What the page hands the phone is
> only half of it: the app does the rest, and these are the app's side. It
> sits beside `docs/revenuecat-app-contract.md`, whose rules all still hold.
>
> **One offer, a code per creator:** the app
> has one Apple offer for the creator program, `partners`, and each
> creator's word (`MAYA`) is their own custom code inside it. Apple names
> only the offer on a subscriber's transaction, never the code typed, so on
> both platforms the creator is known from the word the app records as
> RevenueCat's `$campaign`. Apple's own per-code redemption counts check it.

## 1 · What the code page does (Piggy's side, for the app to rely on)

- **An iPhone or iPad** is sent to Apple's redeem screen with the
  creator's word filled in,
  `https://apps.apple.com/redeem?ctx=offercodes&id=<the app's App Store id>&code=MAYA`.
  The word is Apple's custom code inside the program's offer, so Apple
  names the offer (`partners`) on the subscriber's transaction, and
  RevenueCat reports it as `offer_code`. That names no creator: the app's
  `$campaign` does (§2).
- **An Android phone** is sent to Google Play,
  `https://play.google.com/store/apps/details?id=<the app's package>&referrer=creator%3DMAYA`:
  the install referrer is `creator=MAYA`, URL-encoded once.
- **Every page** shows the word in plain text, so it can be typed wherever
  a link fails (TikTok's and Instagram's own browsers, a computer).

## 2 · iOS: the word recorded, then Apple's redeem screen

- **"Have a partner code?"** on the paywall and in settings, and once in
  onboarding (filled in when the app is opened from a creator's link).
- **What it does with the word typed:**
  1. checks it with Piggy's public word check (§4), and reads `live`
     only: a word that isn't live is answered "this code isn't valid";
  2. sets RevenueCat's reserved `$campaign` attribute to the word in lower
     case (`maya`), before anything is bought, as on Android (§3, step 3);
  3. opens Apple's redeem screen with the word filled in,
     `https://apps.apple.com/redeem?ctx=offercodes&id=<the app's App Store id>&code=MAYA`.
- **The app's field unlocks nothing itself; Apple's redeem screen does**
  (guideline 3.1.1: an app *"may not use their own mechanisms to unlock
  content or functionality"*). The field only records the word and hands
  it to Apple; the free month is Apple's offer code, redeemed at Apple.
- **On launch, sync purchases,** because a code redeemed in the App Store
  before the app's first launch may not arrive as an unfinished
  transaction.
- **The cost of this design,** accepted: a viewer who redeems
  the word at Apple without telling the app (in the App Store's own
  Redeem screen) is credited to no one. Piggy holds the credit to
  Apple's own count of each code, so no creator is credited more
  subscribers than Apple counted redemptions of their word.

## 3 · Android: the referrer once, a typed word, `$campaign`, the creator's offer

1. **Read the install referrer once, on first launch** (the Play Install
   Referrer API keeps it 90 days; Expo's `getInstallReferrerAsync` reads
   it). Parse it as a query string; if `creator` is present, keep its
   value, upper-cased, on the device. Never read it again.
2. **"Have a creator code?"** on the paywall, for a person who installed
   from search. Check what they type with Piggy's public word check (§4).
   `offerTag` is null until the Program page names the offer's tag; on
   Android treat that as not live. A word that isn't live is answered
   `live: false`: the app says the code isn't valid, and buys the usual
   plan. Check a referrer's word the same way before using it.
3. **Set `$campaign` before the purchase:** RevenueCat's reserved
   attribute, to the creator's word in lower case (`maya`), and to nothing
   else. A purchase made right after install can reach RevenueCat before
   an attribute set later is written, and that subscriber would then be
   nobody's. This is the one attribute `docs/revenuecat-app-contract.md`
   §2 allows; it names the creator, never the subscriber.
4. **Buy through the creator offer's tag:** the offer the word check
   names (`offerTag`), chosen through RevenueCat's
   `subscriptionOptions.withTag(offerTag)`. In the Play Console it is an
   offer on each base plan with developer-determined eligibility and a free
   trial of at most 90 days, tagged `rc-ignore-offer` too, so RevenueCat
   never applies it by itself.

## 4 · The word check

```
GET https://go.example.com/api/word/<word>
→ 200 { "live": true, "offerTag": "<the program's Google Play offer tag, or null>" }
→ 200 { "live": false }
→ 429 { "error": "…" }   (too many checks from one network: try again later)
```

- **A word is live while its creator's code is active:** made inside the
  program's offer at Apple, which is itself active, and their deal still
  running. No creator has it, their code isn't made yet, or their deal has
  ended: `live: false`.
- **iOS reads `live` only.**
- **`offerTag` stays, for Android** (§3, step 4).
- It says nothing else about the creator.

## 5 · What the app never does

- It never sends Piggy anything about a person: the word check carries
  only the word, and Piggy keeps no record of who asked (a keyed hash of
  the network's address, for an hour, to hold off scripts).
- It never pays, rewards or mentions a creator in connection with ratings
  or reviews.
- It never shows a code's terms of its own: the code page carries Apple's
  required words, and the full terms are at `go.example.com/terms`.

## 6 · For the app's makers to fill

| What | Value |
|---|---|
| Android package (the Program page's `android_package`) | `________` |
| Google Play offer tag (the Program page's `android_offer_tag`) | `________` |
| App Store id (the project's context) | `________` |
