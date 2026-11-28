import type { StorefrontCode } from "@piggy/core";
import type { AppInput } from "./schema.ts";

/** Every app in every country, app by app: what a watch over a list of competitors runs. */
export const appInputs = (
  appIds: readonly string[],
  countries: readonly StorefrontCode[],
): AppInput[] => appIds.flatMap((appId) => countries.map((country) => ({ appId, country })));
