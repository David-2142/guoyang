// Loads site/.env into process.env for local scripts (db:setup, dev, deploy).
// Values already set in the real environment win. Vercel functions do not use this:
// in production the same names come from the Vercel project's environment variables.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ENV_PATH = fileURLToPath(new URL('../../.env', import.meta.url));

export function loadDotEnv(path = ENV_PATH) {
  if (!existsSync(path)) return false;
  process.loadEnvFile(path);
  return true;
}

/** Names of required variables that are missing or empty. */
export function missingEnv(names, env = process.env) {
  return names.filter((n) => !env[n] || !String(env[n]).trim());
}
