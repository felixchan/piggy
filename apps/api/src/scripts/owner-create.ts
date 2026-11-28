import { connect, schema } from "@piggy/db";
import { requireEnv } from "@piggy/db/env";
import { z } from "zod";
import { createAuth } from "../auth.ts";
import { readEnv } from "../env.ts";
import { ask, askHidden } from "./prompt.ts";

/**
 * `pnpm owner:create`: makes the console's one owner. The owner runs it themselves,
 * in the terminal. `--from-env` reads the test owner from `.env.local`, for
 * the end-to-end smoke; its values are never printed.
 */
const Credentials = z.object({ email: z.email(), password: z.string().min(12) });

const sources = {
  terminal: async () => ({
    email: await ask("Owner email: "),
    password: await askHidden("Password (12 or more characters): "),
  }),
  env: async () => ({
    email: requireEnv("PIGGY_TEST_OWNER_EMAIL"),
    password: requireEnv("PIGGY_TEST_OWNER_PASSWORD"),
  }),
};

const env = readEnv();
const { db, close } = connect(env.DATABASE_URL);
try {
  const [existing] = await db.select({ id: schema.user.id }).from(schema.user).limit(1);
  if (existing) throw new Error("Piggy already has its owner; there is only one.");

  const source = process.argv.includes("--from-env") ? sources.env : sources.terminal;
  const credentials = Credentials.parse(await source());
  const auth = createAuth(
    db,
    { secret: env.BETTER_AUTH_SECRET, baseURL: env.BETTER_AUTH_URL },
    "open",
  );
  await auth.api.signUpEmail({
    body: { ...credentials, name: credentials.email.split("@")[0] ?? "owner" },
  });
  console.log(`The owner is made, in ${new URL(env.DATABASE_URL).pathname.slice(1)}.`);
} finally {
  await close();
}
