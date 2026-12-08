// Access codes and daily usage limits (research R4).

import { createHash, timingSafeEqual } from 'node:crypto';

export const LIMITS = {
  recognize: { code: 50, all: 300 },
  report: { code: 30 },
  question: { user: 10 }, // Q&A: questions per account per Korean day (FR-008)
  mail: { all: 300 },     // login-code mails per day for the whole service (Gmail allows ~500)
  boardPost: { user: 10 },    // 자유게시판: posts per account per Korean day (specs/005)
  boardComment: { user: 50 }, // 자유게시판: comments per account per Korean day
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function parseCodes(raw) {
  return String(raw || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const digest = (s) => createHash('sha256').update(s, 'utf8').digest();

/** Returns the matching configured code, or null. Comparison is constant-time per code. */
export function findCode(codes, given) {
  if (typeof given !== 'string' || !given.trim()) return null;
  const g = digest(given.trim());
  let found = null;
  for (const c of codes) {
    if (timingSafeEqual(digest(c), g)) found = c;
  }
  return found;
}

/** Usage/report scope for a code. The raw code is never stored. */
export function codeScope(code) {
  return 'code:' + createHash('sha256').update(code, 'utf8').digest('hex').slice(0, 16);
}

/** Korean calendar day (UTC+9), e.g. "2026-12-03". */
export function kstDay(now) {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Next midnight in Korea, as an ISO string (UTC). */
export function nextKstMidnight(now) {
  const k = new Date(now.getTime() + KST_OFFSET_MS);
  const next = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() + 1) - KST_OFFSET_MS;
  return new Date(next).toISOString();
}

/**
 * Atomically adds 1 to a counter unless it already reached `limit`.
 * Returns the new count, or null when the limit was reached.
 */
export async function incrementUsage(sql, { day, scope, kind, limit }) {
  const rows = await sql`
    INSERT INTO usage (day, scope, kind, count) VALUES (${day}, ${scope}, ${kind}, 1)
    ON CONFLICT (day, scope, kind) DO UPDATE SET count = usage.count + 1
    WHERE usage.count < ${limit}
    RETURNING count`;
  return rows.length ? Number(rows[0].count) : null;
}

export async function decrementUsage(sql, { day, scope, kind }) {
  await sql`
    UPDATE usage SET count = GREATEST(count - 1, 0)
    WHERE day = ${day} AND scope = ${scope} AND kind = ${kind}`;
}
