import { timestamp } from "drizzle-orm/pg-core";

/** Millisecond timestamps, the precision JavaScript holds, so a cursor round-trips exactly. */
export const at = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });

export const createdAt = () => at("created_at").notNull().defaultNow();
export const updatedAt = () =>
  at("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
