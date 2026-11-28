import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The repository's `.env.local`, where the secrets and the database URL live. */
export const localEnvFile = fileURLToPath(new URL("../../../.env.local", import.meta.url));

/** Loads `.env.local` into `process.env` when it exists; set variables win. */
export const loadLocalEnv = (): void => {
  if (existsSync(localEnvFile)) process.loadEnvFile(localEnvFile);
};

export const requireEnv = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: copy .env.example to .env.local`);
  return value;
};
