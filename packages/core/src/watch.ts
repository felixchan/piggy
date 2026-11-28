import { z } from "zod";

/** The console's preset, and the seed's schedule. */
export const DAILY_AT_SEVEN = "0 7 * * *";

const cronField = /^[\d*/,\-A-Za-z]+$/;

export const Cron = z
  .string()
  .trim()
  .refine((cron) => {
    const fields = cron.split(/\s+/);
    return fields.length === 5 && fields.every((field) => cronField.test(field));
  }, "a five-field cron, such as 0 7 * * *");

const isTimeZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

export const TimeZone = z.string().min(1).refine(isTimeZone, "an IANA time zone");

/** `POST /api/watches`. Each input is checked against the tool's own schema. */
export const NewWatch = z.object({
  name: z.string().trim().min(1).max(120),
  toolId: z.string().min(1),
  inputs: z.array(z.unknown()).min(1),
  projectId: z.uuid().nullable().default(null),
  cron: Cron,
  timezone: TimeZone,
  enabled: z.boolean().default(true),
});
export type NewWatch = z.infer<typeof NewWatch>;

/** A watch keeps its tool for life; everything else can change. */
export const WatchPatch = z
  .object({
    name: NewWatch.shape.name,
    inputs: NewWatch.shape.inputs,
    projectId: z.uuid().nullable(),
    cron: Cron,
    timezone: TimeZone,
    enabled: z.boolean(),
  })
  .partial();
export type WatchPatch = z.infer<typeof WatchPatch>;
