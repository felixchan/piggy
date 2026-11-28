import { createHmac, randomBytes } from "node:crypto";
import { connectionStore } from "@piggy/connections";
import type { AnyImporter } from "@piggy/core";
import type { Database } from "@piggy/db";
import { importService } from "@piggy/imports";
import { keyringOf, readReference, signReference } from "@piggy/secrets";
import { repositoryPlaybooks } from "./env.ts";
import type { Services, Session } from "./services.ts";

/** The owner's zone in every api test, set here and nowhere else. */
export const TEST_ZONE = "America/Chicago";

/** Who every test request is signed in as. */
export const testOwner: Session = {
  user: { id: "u1", email: "owner@piggy.test", name: "Owner", twoFactorEnabled: false },
};

/** A queue that sends nothing and schedules nothing. */
export const quietQueue: Services["queue"] = {
  sendRuns: async () => {},
  syncWatch: async () => {},
  removeWatch: async () => {},
  sendImport: async () => {},
  syncImport: async () => {},
  sendCodes: async () => {},
  sendCodesSweep: async () => {},
  sendSettle: async () => {},
  sendPayeesSync: async () => {},
  sendPayouts: async () => {},
  wake: async () => {},
};

export interface TestServicesOptions extends Partial<Omit<Services, "db">> {
  /** What the imports service reads, unless the test brings its own service: none. */
  importers?: readonly AnyImporter[];
}

/**
 * The api's services for a database test: the quiet queue, the signed-in
 * owner, a connection store under a fresh keyring, an imports service over
 * that queue, a fetch that throws, a silent log, no public address, the
 * door and the pages at the api's own, references signed under that
 * keyring, the repository's playbooks, two-factor not required, and the
 * owner in Chicago, as the tests were written. A
 * test gives only what it needs otherwise; a new service is added here
 * once, not in every test.
 */
export const testServices = (
  db: Database,
  { importers = [], ...given }: TestServicesOptions = {},
): Services => {
  const queue = given.queue ?? quietQueue;
  const keyring = keyringOf(randomBytes(32).toString("base64"));
  return {
    db,
    queue,
    auth: {
      handler: async () => new Response(null, { status: 404 }),
      session: async () => testOwner,
    },
    connections: connectionStore({ db, keyring, queue }),
    imports: importService({ db, queue, importers, zone: TEST_ZONE }),
    fetch: async (input) => {
      throw new Error(`a test reached the network: ${String(input)}`);
    },
    log: () => {},
    publicUrl: null,
    doorUrl: "http://127.0.0.1:4310/mcp",
    pagesUrl: "http://127.0.0.1:4310",
    references: {
      sign: (owner, id) => signReference(keyring, owner, id),
      read: (token) => readReference(keyring, token),
    },
    playbooks: repositoryPlaybooks,
    requireTwoFactor: false,
    zone: TEST_ZONE,
    ...given,
  };
};

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32, as a `totpURI` carries its secret. */
const fromBase32 = (text: string): Buffer => {
  let bits = "";
  for (const char of text.replace(/=+$/, "").toUpperCase()) {
    const value = BASE32.indexOf(char);
    if (value < 0) throw new Error(`not base32: ${char}`);
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
};

/**
 * The code an authenticator app shows for a secret (base32, as the console
 * shows it and a `totpURI` carries it): RFC 6238, HMAC-SHA1, six digits,
 * thirty seconds. Tests make their codes with it, as a phone would.
 */
export const totpCode = (secret: string, at: number = Date.now()): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 0xf;
  const value = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
};
