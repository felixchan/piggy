import type { StorefrontCode } from "@piggy/core";
import { appInputs } from "@piggy/tool-appstore-app";
import type { ReviewsInput } from "./schema.ts";

/**
 * Every app in every country, app by app: the listing tool's product, which
 * asks the same two things this tool does.
 */
export const reviewsInputs: (
  appIds: readonly string[],
  countries: readonly StorefrontCode[],
) => ReviewsInput[] = appInputs;
