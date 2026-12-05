// School-email account helpers. specs/004-qna-community research R2–R5.
// The email address itself is never stored: only HMAC(AUTH_SECRET, email). Codes, passwords and
// session tokens are stored as hashes too. A mail code is needed only to sign up or reset a password.

import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

export const SCHOOL_DOMAIN = 'kangnam.ac.kr';
export const CODE_TTL_MS = 10 * 60 * 1000;
export const CODE_MAX_ATTEMPTS = 5;
export const RESEND_MS = 60 * 1000;
export const HOURLY_CODES = 5;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const COOKIE_NAME = 'sid';

const EMAIL_RE = /^[a-z0-9._%+-]{1,64}@kangnam\.ac\.kr$/;

/** Trimmed, lower-cased school address, or null when it is not exactly @kangnam.ac.kr. */
export function normalizeSchoolEmail(raw) {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) return null;
  return e;
}

const hmac = (secret, text) => createHmac('sha256', secret).update(text, 'utf8').digest('hex');

export function emailHash(secret, email) {
  return hmac(secret, 'email:' + email);
}

/** Six digits, leading zeros kept. */
export function newCode() {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function hashCode(secret, emailHashHex, code) {
  return hmac(secret, 'code:' + emailHashHex + ':' + code);
}

export function checkCode(secret, emailHashHex, code, storedHash) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code) || typeof storedHash !== 'string') return false;
  const a = Buffer.from(hashCode(secret, emailHashHex, code), 'hex');
  const b = Buffer.from(storedHash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function newSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token) {
  return createHash('sha256').update(String(token), 'utf8').digest('hex');
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k && !(k in out)) {
      try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
    }
  }
  return out;
}

function cookie(value, maxAgeSec, secure) {
  return `${COOKIE_NAME}=${value}; HttpOnly;${secure ? ' Secure;' : ''} SameSite=Lax; Path=/api; Max-Age=${maxAgeSec}`;
}

export function sessionCookie(token, { secure = true } = {}) {
  return cookie(token, Math.floor(SESSION_TTL_MS / 1000), secure);
}

export function clearCookie({ secure = true } = {}) {
  return cookie('', 0, secure);
}

// ----- passwords (sign-up once with a mail code, then email + password) -----

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 100;
export const LOGIN_MAX_FAILS = 5;            // wrong passwords in a row before the account is locked
export const LOGIN_LOCK_MS = 15 * 60 * 1000;
export const CODE_PURPOSES = ['signup', 'reset'];

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function scryptAsync(password, salt, len) {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, len, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))));
}

/** Null when acceptable, else a short reason code: 'short' | 'long' | 'weak'. */
export function passwordProblem(pw) {
  if (typeof pw !== 'string' || pw.length < PASSWORD_MIN) return 'short';
  if (pw.length > PASSWORD_MAX) return 'long';
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'weak'; // letters and digits both
  return null;
}

/** "scrypt$<salt b64url>$<key b64url>" — salted, slow hash. */
export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, 32);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/** Constant-time check. A missing hash still costs one scrypt run, so unknown accounts take as long. */
export async function verifyPassword(pw, stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  const ok = parts.length === 3 && parts[0] === 'scrypt';
  const salt = ok ? Buffer.from(parts[1], 'base64url') : randomBytes(16);
  const key = await scryptAsync(typeof pw === 'string' ? pw : '', salt, 32);
  if (!ok) return false;
  const want = Buffer.from(parts[2], 'base64url');
  return want.length === key.length && timingSafeEqual(want, key);
}

/** AUTH_SECRET must be long enough to make the email HMAC unguessable. */
export function validSecret(secret) {
  return typeof secret === 'string' && secret.trim().length >= 32;
}
