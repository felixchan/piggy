import type { FormField } from "@piggy/core";
import { describe, expect, it } from "vitest";
import { differences, draftOf, saveBody, stateOf } from "./connections.ts";

const field = (name: string, optional = false): FormField => ({
  name,
  title: name,
  multiline: false,
  optional,
});
const form = {
  settings: [field("issuerId"), { ...field("appId", true), fromProject: "appStoreId" as const }],
  secret: [field("privateKey")],
};

describe("a connection's card", () => {
  it("is not connected until a secret is saved, then shows its status", () => {
    expect(stateOf({ saved: false, hasSecret: false, status: "unchecked" })).toBe("not-connected");
    expect(stateOf({ saved: true, hasSecret: false, status: "unchecked" })).toBe("not-connected");
    expect(stateOf({ saved: true, hasSecret: true, status: "failing" })).toBe("failing");
  });

  it("starts its form from what was saved", () => {
    expect(draftOf(form.settings, { issuerId: "abc" })).toEqual({ issuerId: "abc", appId: "" });
  });

  it("starts a setting the project holds too from the project's, only while its own is empty", () => {
    const project = { appStoreId: "6450000000" };
    expect(draftOf(form.settings, { issuerId: "abc" }, project)).toEqual({
      issuerId: "abc",
      appId: "6450000000",
    });
    expect(draftOf(form.settings, { appId: "6450000001" }, project).appId).toBe("6450000001");
    expect(draftOf(form.secret, {}, project)).toEqual({ privateKey: "" });
  });

  it("names both values in one line when the saved setting and the project's differ", () => {
    const saved = (settings: Record<string, unknown>) => ({ saved: true, settings, form });
    expect(differences(saved({ appId: "6450000000" }), { appStoreId: "6450000000" })).toEqual([]);
    expect(differences(saved({ appId: "6450000001" }), { appStoreId: "6450000000" })).toEqual([
      "The project's App Store id is 6450000000, and this connection's appId is 6450000001.",
    ]);
    expect(differences(saved({}), { appStoreId: "6450000000" })).toEqual([
      "The project's App Store id is 6450000000, and this connection's appId is not set.",
    ]);
    expect(differences(saved({ appId: "6450000001" }), {})).toEqual([
      "The project's App Store id is not set, and this connection's appId is 6450000001.",
    ]);
    expect(differences(saved({}), {})).toEqual([]);
    // Nothing saved yet: nothing to differ.
    expect(differences({ ...saved({}), saved: false }, { appStoreId: "6450000000" })).toEqual([]);
  });

  it("sends the secret only when one was typed, and leaves out an empty optional field", () => {
    expect(saveBody(form, { issuerId: " abc ", appId: "" }, { privateKey: " " })).toEqual({
      settings: { issuerId: "abc" },
    });
    expect(saveBody(form, { issuerId: "", appId: "123" }, { privateKey: "key" })).toEqual({
      settings: { issuerId: "", appId: "123" },
      secret: { privateKey: "key" },
    });
  });
});
