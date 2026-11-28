import { describe, expect, it } from "vitest";
import { addCompetitors, ProjectContext, Slug } from "./project.ts";

describe("ProjectContext", () => {
  it("accepts known storefronts and fills the empty lists", () => {
    expect(ProjectContext.parse({ countries: ["us", "au", "nz"] })).toEqual({
      countries: ["us", "au", "nz"],
      competitors: [],
      terms: [],
    });
  });

  it("keeps the moment tags lower-cased, one word or hyphenated words each", () => {
    expect(ProjectContext.parse({ momentTags: [" Sun ", "skin-care"] }).momentTags).toEqual([
      "sun",
      "skin-care",
    ]);
    expect(ProjectContext.safeParse({ momentTags: ["sun safety"] }).error?.issues[0]?.path).toEqual(
      ["momentTags", 0],
    );
  });

  it("rejects an unknown storefront", () => {
    const result = ProjectContext.safeParse({ countries: ["us", "zz"] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["countries", 1]);
  });
});

describe("Slug", () => {
  it("reserves the word the run filter uses for no project", () => {
    expect(Slug.safeParse("none").success).toBe(false);
    expect(Slug.safeParse("tidewise").success).toBe(true);
  });
});

describe("addCompetitors", () => {
  const context = ProjectContext.parse({
    countries: ["us"],
    competitors: [{ appStoreId: "2", name: "His own name for two" }],
  });

  it("appends the new ones and keeps what is there, as it is", () => {
    const added = addCompetitors(context, [
      { appStoreId: "1", name: "One" },
      { appStoreId: "2", name: "Two" },
      { appStoreId: "1", name: "One again" },
    ]);
    expect(added.competitors).toEqual([
      { appStoreId: "2", name: "His own name for two" },
      { appStoreId: "1", name: "One" },
    ]);
    expect(added.countries).toEqual(["us"]);
  });

  it("changes nothing when every one is there", () => {
    expect(addCompetitors(context, [{ appStoreId: "2", name: "Two" }])).toEqual(context);
  });
});
