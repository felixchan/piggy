import { loadLocalEnv, requireEnv } from "@piggy/db/env";
import { writeSample } from "../write.ts";

/**
 * `DATABASE_URL=<…/piggy_test_…> pnpm --filter @piggy/ledger-sample write`:
 * the sample ledger, into a test database only.
 */
loadLocalEnv();
const seed = Number(process.env.PIGGY_SAMPLE_SEED ?? 1);
const campaigns = (process.env.PIGGY_SAMPLE_CAMPAIGNS ?? "").split(",").filter(Boolean);
const creators = process.env.PIGGY_SAMPLE_CREATORS === "1";
const { projectId, imports } = await writeSample(requireEnv("DATABASE_URL"), {
  seed,
  campaigns,
  creators,
});
for (const row of imports) {
  console.log(
    `${row.source}: ${row.status}, ${row.rowsWritten} rows, ${row.windowFrom} to ${row.windowUntil}${row.error ? ` (${row.error})` : ""}`,
  );
}
console.log(`project ${projectId}`);
