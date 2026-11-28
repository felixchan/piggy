import { describe, expect, it } from "vitest";
import { z } from "zod";
import { formFields, reasonOfStatus } from "./connector.ts";

describe("formFields", () => {
  it("reads each field's title, its kind of input and whether it may be left out", () => {
    const schema = z.object({
      issuerId: z.string().meta({ title: "Issuer id", placeholder: "57246542-…" }),
      appId: z
        .string()
        .optional()
        .meta({ title: "App id", description: "Optional.", fromProject: "appStoreId" }),
      privateKey: z.string().meta({ title: "Private key", multiline: true }),
    });
    expect(formFields(schema)).toEqual([
      {
        name: "issuerId",
        title: "Issuer id",
        placeholder: "57246542-…",
        description: undefined,
        multiline: false,
        optional: false,
      },
      {
        name: "appId",
        title: "App id",
        description: "Optional.",
        placeholder: undefined,
        multiline: false,
        optional: true,
        fromProject: "appStoreId",
      },
      {
        name: "privateKey",
        title: "Private key",
        description: undefined,
        placeholder: undefined,
        multiline: true,
        optional: false,
      },
    ]);
  });

  it("refuses a field with no title", () => {
    expect(() => formFields(z.object({ bare: z.string() }))).toThrow(/"bare" has no title/);
  });
});

describe("reasonOfStatus", () => {
  it("reads a service's no from its status", () => {
    expect([401, 403, 404, 429, 500, 503, 418].map(reasonOfStatus)).toEqual([
      "refused",
      "forbidden",
      "missing",
      "unavailable",
      "unavailable",
      "unavailable",
      "unexpected",
    ]);
  });
});
