import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { describeError, jsonLog, REDACTED, redact, redactText } from "./redact.ts";

const pem = generateKeyPairSync("ec", { namedCurve: "P-256" })
  .privateKey.export({ type: "pkcs8", format: "pem" })
  .toString();
const apiKey = "sk_live1234567890abcdef";
const jwt = "eyJhbGciOiJFUzI1NiJ9.eyJpc3MiOiJ4In0.c2lnbmF0dXJl";

describe("redact", () => {
  it("removes every field named like a secret, at any depth", () => {
    expect(
      redact({
        kind: "revenuecat",
        settings: { projectId: "proj1", keyId: "ABC123" },
        secret: { apiKey },
        nested: [{ privateKey: pem, serviceAccount: { client_email: "x" } }],
        headers: { Authorization: `Bearer ${apiKey}`, accept: "json" },
      }),
    ).toEqual({
      kind: "revenuecat",
      settings: { projectId: "proj1", keyId: "ABC123" },
      secret: REDACTED,
      nested: [{ privateKey: REDACTED, serviceAccount: REDACTED }],
      headers: { Authorization: REDACTED, accept: "json" },
    });
  });

  it("removes secrets written into an error's text", () => {
    const texts = [
      `401 for Authorization: Bearer ${apiKey}`,
      `the body was {"apiKey":"${apiKey}","projectId":"proj1"}`,
      `privateKey=${apiKey}&keyId=ABC123`,
      `could not import ${pem}`,
      `assertion ${jwt} was rejected`,
      JSON.stringify({ private_key: pem, client_email: "piggy@x.iam.gserviceaccount.com" }),
    ];
    for (const text of texts) {
      const out = redactText(text);
      expect(out).toContain(REDACTED);
      for (const secret of [apiKey, jwt, "PRIVATE KEY-----", pem.split("\n")[1] ?? "x"]) {
        expect(out).not.toContain(secret);
      }
    }
    expect(redactText(`privateKey=${apiKey}&keyId=ABC123`)).toBe(
      `privateKey=${REDACTED}&keyId=ABC123`,
    );
    expect(describeError(new Error(`Bearer ${apiKey}`))).toBe(`Error: Bearer ${REDACTED}`);
  });

  it("removes an agent's door key wherever it is written", () => {
    const key = "pig_Zm9vYmFyYmF6cXV4LXF1dXgtY29yZ2UtZ3JhdWx0LWdhcnBseQ";
    expect(redactText(`no agent has the key ${key}.`)).toBe(`no agent has the key ${REDACTED}.`);
    expect(JSON.stringify(redact({ made: { key } }))).not.toContain(key);
  });

  it("leaves what is not a secret as it was", () => {
    const text =
      "App Store Connect answered 401: NOT_AUTHORIZED, keyId ABC123, site sc-domain:example.com";
    expect(redactText(text)).toBe(text);
  });
});

describe("jsonLog", () => {
  it("writes one JSON line per call, with no secret in it", () => {
    const lines: string[] = [];
    const log = jsonLog((line) => lines.push(line));
    log("check failed", {
      kind: "revenuecat",
      secret: { apiKey },
      error: new Error(`401 for Bearer ${apiKey}`),
    });
    log(`saw ${apiKey}`);
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line).not.toContain(apiKey);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      message: "check failed",
      kind: "revenuecat",
      secret: REDACTED,
      error: `Error: 401 for Bearer ${REDACTED}`,
    });
  });
});
