import type { ConnectorKind } from "@piggy/connectors";
import type { AnyImporter, Importer } from "@piggy/core";
import { appStoreConnectImporter } from "@piggy/importer-app-store-connect";
import { revenueCatImporter } from "@piggy/importer-revenuecat";
import { searchConsoleImporter } from "@piggy/importer-search-console";

/** An importer whose source is one of the registry's connectors. */
export type KnownImporter = Importer<ConnectorKind>;

/**
 * The one list of importers: how each connector's source reaches the
 * ledger. Adding one is its package plus one line here; the
 * worker, the api and the console read nothing else. Tests register
 * importers of their own, never here.
 */
export const importers: readonly KnownImporter[] = [
  appStoreConnectImporter,
  revenueCatImporter,
  searchConsoleImporter,
];

const bySource = new Map<string, AnyImporter>(importers.map((i) => [i.source, i]));

export const getImporter = (source: string): AnyImporter | undefined => bySource.get(source);
