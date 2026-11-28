# @piggy/tool-keyword-field

Packs the App Store's hidden 100-character keyword field from an app's
title, its subtitle and the terms worth being found for, in priority order,
and says which terms the listing then covers. It reads nothing outside: it
is pure arithmetic, kept as a run so that each version of a listing's field
is recorded and can be compared.

- `rules.ts`: the store's rules as data. The limit and the separator; the
  words never worth the room; the words the listing must not use, each with
  why; the plural table, so a word and its plural are listed once.
- `wordsOf(text)` and `singularOf(word)`: how a text becomes words, and the
  form a word is listed under.
- `pack(input)`: the walk. Each term's words in turn; the first row of the
  exclusion table that holds keeps a word out (in the title, in the
  subtitle, never worth the room, must not use, already listed, no room);
  a word that does not fit is passed over and the next one tried.
- `coverage({ title, subtitle, keywords }, terms)`: whether each term's
  words are all searched, across the three places, and which are missing.
  Words never worth the room are not counted.
- No watch inputs and no recordings: a watch over arithmetic is pointless,
  and there is nothing outside to replay.

Other apps' names are words the listing must not use too. They belong to
each project, so a run passes them in `exclude`.

What it cannot know: the rules are the craft's account of the store, not
Apple's. The plural table is a small English one, and Apple does not say
which words it ignores.
