import { connect, type Import, imports, projects } from "@piggy/db";
import { testDatabaseOf } from "@piggy/db/testing";
import { writeImport } from "@piggy/imports";
import {
  type SampleOptions,
  type SampleSource,
  sampleDeclared,
  sampleLedger,
  sampleProject,
} from "./sample.ts";

/**
 * Writes the sample ledger into a test database, under its made-up
 * project, through the one write path: one import per source. It refuses
 * any database not named `piggy_test…`: the owner's never holds made-up
 * numbers. Writing it again writes the same rows again.
 */
export const writeSample = async (
  url: string,
  options: SampleOptions = {},
): Promise<{ projectId: string; imports: Import[] }> => {
  testDatabaseOf(url, "write the sample ledger into");
  const sample = sampleLedger(options);
  const { db, close } = connect(url);
  try {
    const project =
      (await projects.bySlug(db, sampleProject.slug)) ?? (await projects.create(db, sampleProject));
    const written: Import[] = [];
    for (const source of Object.keys(sample.sources) as SampleSource[]) {
      const rows = sample.sources[source];
      const queued = await imports.create(db, {
        projectId: project.id,
        source,
        window: sample.window,
        trigger: "manual",
      });
      written.push(await writeImport(db, queued, sampleDeclared[source], rows));
    }
    return { projectId: project.id, imports: written };
  } finally {
    await close();
  }
};
