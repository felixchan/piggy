import { appStoreConnectOrder, fieldTable, type ListingFields, textOf } from "./fields.ts";

/**
 * The fields as plain text, ready to paste: each under App Store Connect's
 * own name for it, in App Store Connect's order, a blank line between.
 */
export const exportText = (fields: ListingFields): string =>
  `${appStoreConnectOrder
    .map((id) => `${fieldTable[id].label}\n${textOf(fields, id)}`)
    .join("\n\n")}\n`;
