// Sets a Q&A account role (operators only, specs/004 T032):
//   npm run qna:role -- someone@kangnam.ac.kr helper     (student | helper | staff | admin)
// Uses DATABASE_URL and AUTH_SECRET from site/.env (or the environment). AUTH_SECRET must be the same
// value the deployed site uses, otherwise the role lands on a different account hash.
// The email address itself is never stored — only its HMAC, like the login does.

import { emailHash, normalizeSchoolEmail, validSecret } from '../backend/lib/auth.js';
import { createPgStore } from '../backend/lib/community-store.js';
import { getSql } from '../backend/lib/db.js';
import { loadDotEnv } from '../backend/lib/env.js';

const ROLES = ['student', 'helper', 'staff', 'admin'];

function usage(msg) {
  if (msg) console.error(msg);
  console.error('usage: npm run qna:role -- <name@kangnam.ac.kr> <student|helper|staff|admin>');
  process.exit(2);
}

loadDotEnv();
const [rawEmail, role] = process.argv.slice(2);
if (!rawEmail || !role) usage();
const email = normalizeSchoolEmail(rawEmail);
if (!email) usage('Only @kangnam.ac.kr addresses can have an account.');
if (!ROLES.includes(role)) usage(`Unknown role "${role}".`);
if (!validSecret(process.env.AUTH_SECRET)) usage('AUTH_SECRET is missing or shorter than 32 characters (see .env.example).');
const sql = getSql(process.env);
if (!sql) usage('DATABASE_URL is not set.');

try {
  const store = createPgStore(sql);
  const existed = await store.findUserByHash(emailHash(process.env.AUTH_SECRET, email));
  const user = await store.setRole(emailHash(process.env.AUTH_SECRET, email), role);
  console.log(`${existed ? 'updated' : 'created'} account #${user.id}: role = ${user.role}`);
  if (role !== 'student') console.log('The person sees the "Waiting" tab after their next page load.');
  process.exit(0);
} catch (e) {
  console.error('failed:', e.message);
  process.exit(1);
}
