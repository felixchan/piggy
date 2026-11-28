import { asc } from "drizzle-orm";
import type { Database } from "./client.ts";
import { user } from "./schema/index.ts";

/** The console's one owner's name, from the user row; undefined until the owner is made. */
export const name = async (db: Database): Promise<string | undefined> => {
  const [owner] = await db
    .select({ name: user.name })
    .from(user)
    .orderBy(asc(user.createdAt))
    .limit(1);
  return owner?.name;
};
