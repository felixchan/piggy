import { TimeZone } from "./watch.ts";

/** The owner's zone when `PIGGY_TIMEZONE` names none. */
export const DEFAULT_OWNER_ZONE = "UTC";

/**
 * **`PIGGY_TIMEZONE`, the owner's zone (IANA):** when the daily imports
 * and the creators' schedules run, and the days payday, a batch's month
 * and a payout's year are counted in. The api, the worker and the portal
 * each read it once; the kernel keeps none of its own.
 */
export const OwnerZone = TimeZone.default(DEFAULT_OWNER_ZONE);
