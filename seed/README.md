# Seeds

`pnpm db:seed [file]` reads one of these, a `SeedFile` (`apps/api/src/seed.ts`);
with no file, `tidewise.json`.

`tidewise.json` is the sample: Tidewise, a made-up tide-times app by Example
Co., the same project as `@piggy/ledger-sample`'s. Its first term, "uv index",
and its two competitors are the queries the tools' recordings answer, so the
smoke runs the seeded project through them with no live call.
