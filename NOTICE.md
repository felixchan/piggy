# Notices

Piggy is MIT-licensed (`LICENSE`). It ships or builds in the work of
others, and these are the attributions their licences ask for. Every other
direct dependency is under MIT, ISC or Apache-2.0, and its licence travels
with it in `node_modules`; none of them asks for a notice in this
repository.

## Geist and Geist Mono

Copyright 2024 The Geist Project Authors
(<https://github.com/vercel/geist-font>).

The fonts are licensed under the SIL Open Font License, Version 1.1. The
sample portal ships them in `portal/tidewise/fonts/`, beside the licence's
full text, `Geist-OFL.txt`. The console loads them from
`@fontsource-variable/geist` and `@fontsource-variable/geist-mono`, under
the same licence.

## date-holidays

The moments tool reads holidays from `date-holidays`, by commenthol. Its
code is under the ISC licence. Its holiday data is available under
Creative Commons Attribution-ShareAlike 3.0
(<https://creativecommons.org/licenses/by-sa/3.0/>), as its `LICENSE` file
says; its `package.json` declares `(ISC AND CC-BY-3.0)`. The data draws on
Wikipedia's articles, and the attribution, a list of those articles, is in
the package's `LICENSE`. Piggy does not copy the data into this
repository, but a built console and worker include it: whoever distributes
a build carries this attribution and the package's `LICENSE` with it.

## shadcn/ui

The components in `packages/ui/src/components/` began as copies of
shadcn/ui's.

MIT License, Copyright (c) 2023 shadcn
(<https://github.com/shadcn-ui/ui>).

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Development tools with notices

Playwright (`@playwright/test`) and TypeScript are Apache-2.0 and carry
`NOTICE` files of their own. They run the checks and the build, and are
never shipped in what Piggy builds.

## The recordings in `fixtures/`

The files under each package's `fixtures/` are test data. Some are replies
recorded once from Apple's and Google's public endpoints. The others were
written by hand from a provider's documentation, in the shape of its
replies. The recorded replies are trimmed to what the tests read, except
the App Store's and Google's suggestion replies, which hold only suggested
search terms and are kept whole. The text in them, such as an app's
description or a review, belongs to its authors and is outside the MIT
licence.
