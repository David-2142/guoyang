// Deploys site/ to Vercel using values from site/.env.
//   npm run deploy
// 1. links the Vercel project (first run only, creates .vercel/)
// 2. sets (overwrites) OPENAI_API_KEY, DATABASE_URL, ACCESS_CODES, GMAIL_USER, GMAIL_APP_PASSWORD, AUTH_SECRET as Production env vars (values go through stdin, never printed)
// 3. deploys to production
// Run `npm run db:setup` first so the database has its tables and menu data.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isLocalUrl } from '../backend/lib/db.js';
import { ENV_PATH, loadDotEnv, missingEnv } from '../backend/lib/env.js';

const SITE = fileURLToPath(new URL('..', import.meta.url));
const PROJECT = process.env.VERCEL_PROJECT || 'student-helper-price';
const SERVER_VARS = ['OPENAI_API_KEY', 'DATABASE_URL', 'ACCESS_CODES', 'GMAIL_USER', 'GMAIL_APP_PASSWORD', 'AUTH_SECRET'];
const OPTIONAL_VARS = ['BUS_API_KEY'];

if (!loadDotEnv()) {
  console.error(`No ${ENV_PATH}. Copy .env.example to .env and fill in the values.`);
  process.exit(1);
}
const missing = missingEnv([...SERVER_VARS, 'VERCEL_TOKEN']);
if (missing.length) {
  console.error(`Fill these in ${ENV_PATH}: ${missing.join(', ')}`);
  process.exit(1);
}
if (isLocalUrl(process.env.DATABASE_URL.trim())) {
  console.error(`DATABASE_URL in ${ENV_PATH} points at the local DB. Put the Neon URL back, run npm run db:setup, then deploy.`);
  process.exit(1);
}

const token = process.env.VERCEL_TOKEN.trim();
function vercel(args, { input, allowFail = false } = {}) {
  const shown = ['vercel', ...args].join(' ');
  console.log(`> ${shown}`);
  const r = spawnSync('npx', ['--yes', 'vercel@latest', ...args, '--token', token], {
    cwd: SITE,
    input,
    stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'],
    shell: process.platform === 'win32',
  });
  if (r.status !== 0 && !allowFail) {
    console.error(`failed: ${shown}`);
    process.exit(r.status || 1);
  }
  return r.status === 0;
}

if (!existsSync(new URL('../.vercel/project.json', import.meta.url))) {
  vercel(['link', '--yes', '--project', PROJECT]);
}

// --force overwrites an existing value (newer Vercel CLIs refuse `env rm` without a typed confirmation).
for (const name of SERVER_VARS) {
  vercel(['env', 'add', name, '--environment', 'production', '--force', '--yes'], { input: process.env[name].trim() });
}
// Optional: bus arrival info works only when this is set.
for (const name of OPTIONAL_VARS) {
  if (process.env[name]?.trim()) {
    vercel(['env', 'add', name, '--environment', 'production', '--force', '--yes'], { input: process.env[name].trim() });
  }
}

vercel(['deploy', '--prod', '--yes']);
console.log('Deployed. Check /api/health on the production URL above.');
