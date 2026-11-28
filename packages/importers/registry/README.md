# @piggy/importers

**The one list of importers:** how each connector's source reaches the
ledger, one line each: App Store Connect, RevenueCat and Search Console:

```ts
export const importers: readonly KnownImporter[] = [
  appStoreConnectImporter,
  revenueCatImporter,
  searchConsoleImporter,
];
```

An importer is `defineImporter(connector, spec)` (`@piggy/core`), in a
package of its own under `packages/importers/<kind>/`. Its `source` is its
connector's kind, and its `run` and `ready` see that connector's settings
and secret, typed. The worker, the api and the console read nothing else.

Tests register importers of their own (the worker's `importers` option,
the api's `importService`), never here.
