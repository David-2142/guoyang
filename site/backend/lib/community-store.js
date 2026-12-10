// All Q&A SQL in one place (parameterized only). The handlers call these methods; tests use the
// in-memory twin in test/fakes.mjs (createMemoryStore) with the same methods and return shapes.
// Works with Neon's HTTP driver and the local `pg` wrapper: both offer sql.query(text, params).
// Times are passed in as ISO strings so tests and SQL agree on "now".

import { decrementUsage, incrementUsage } from './access.js';
import { adminPgMethods } from './admin-store.js';
import { boardPgMethods } from './board-store.js';

const iso = (d) => new Date(d).toISOString();
const one = (rows) => rows[0] ?? null;

const Q_COLS = `q.id, q.author_id, q.title, q.body, q.category, q.is_public, q.solved, q.created_at,
  (SELECT count(*)::int FROM answers a WHERE a.question_id = q.id) AS answer_count`;

export function createPgStore(sql) {
  const query = (text, params = []) => sql.query(text, params);

  return {
    // 자유게시판 (specs/005-free-board): lib/board-store.js
    ...boardPgMethods(sql),
    // 관리자 (specs/007-admin): lib/admin-store.js
    ...adminPgMethods(sql),

    // ----- usage counters (shared table with price check) -----
    incrementUsage: (args) => incrementUsage(sql, args),
    decrementUsage: (args) => decrementUsage(sql, args),

    async categories() {
      return (await query('SELECT name_ko FROM guide_categories ORDER BY sort_order')).map((r) => r.name_ko);
    },

    // ----- users -----
    async findUserByHash(emailHash) {
      return one(await query('SELECT id, role FROM users WHERE email_hash = $1', [emailHash]));
    },
    /** Login data of an address, or null. `password_hash` is null for a role set before sign-up. */
    async accountByHash(emailHash) {
      return one(await query(
        'SELECT id, role, password_hash, failed_logins, locked_until FROM users WHERE email_hash = $1', [emailHash]));
    },
    /** Sign-up or password reset: creates the account if needed (keeping a pre-set role). */
    async setPassword(emailHash, passwordHash, now) {
      return one(await query(
        `INSERT INTO users (email_hash, password_hash, last_login_at) VALUES ($1, $2, $3::timestamptz)
         ON CONFLICT (email_hash) DO UPDATE SET password_hash = EXCLUDED.password_hash,
           last_login_at = EXCLUDED.last_login_at, failed_logins = 0, locked_until = NULL
         RETURNING id, role`, [emailHash, passwordHash, iso(now)]));
    },
    /** One more wrong password; at `max` the account locks until `lockUntil` and the count restarts. */
    async loginFailed(userId, max, lockUntil) {
      const r = one(await query(
        `UPDATE users SET
           locked_until = CASE WHEN failed_logins + 1 >= $2 THEN $3::timestamptz ELSE locked_until END,
           failed_logins = CASE WHEN failed_logins + 1 >= $2 THEN 0 ELSE failed_logins + 1 END
         WHERE id = $1 RETURNING failed_logins, locked_until`, [userId, max, iso(lockUntil)]));
      return r ? { failedLogins: Number(r.failed_logins), lockedUntil: r.locked_until ? new Date(r.locked_until) : null } : null;
    },
    async loginOk(userId, now) {
      await query('UPDATE users SET failed_logins = 0, locked_until = NULL, last_login_at = $2::timestamptz WHERE id = $1', [userId, iso(now)]);
    },
    async setRole(emailHash, role) {
      return one(await query(
        `INSERT INTO users (email_hash, role) VALUES ($1, $2)
         ON CONFLICT (email_hash) DO UPDATE SET role = EXCLUDED.role
         RETURNING id, role`, [emailHash, role]));
    },
    /** Withdraw: private questions go (their answers cascade), the rest is cleaned up by foreign keys. */
    async deleteUser(userId) {
      await query(
        `WITH dq AS (DELETE FROM questions WHERE author_id = $1 AND NOT is_public)
         DELETE FROM users WHERE id = $1`, [userId]);
    },

    // ----- login codes -----
    async codeStats(emailHash, now) {
      const r = one(await query(
        `SELECT max(created_at) AS last_at,
                count(*) FILTER (WHERE created_at > $2::timestamptz - interval '1 hour')::int AS last_hour
         FROM auth_codes WHERE email_hash = $1`, [emailHash, iso(now)]));
      return { lastAt: r?.last_at ? new Date(r.last_at) : null, lastHour: Number(r?.last_hour || 0) };
    },
    async insertCode({ emailHash, codeHash, purpose, now, expiresAt }) {
      return one(await query(
        `INSERT INTO auth_codes (email_hash, code_hash, purpose, created_at, expires_at)
         VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz) RETURNING id`,
        [emailHash, codeHash, purpose, iso(now), iso(expiresAt)])).id;
    },
    async deleteCode(id) {
      await query('DELETE FROM auth_codes WHERE id = $1', [id]);
    },
    async pruneCodes(before) {
      await query('DELETE FROM auth_codes WHERE created_at < $1::timestamptz', [iso(before)]);
    },
    /** The newest code of this address if it can still be used, else null. */
    async latestCode(emailHash) {
      return one(await query(
        `SELECT id, code_hash, purpose, attempts, expires_at, used_at FROM auth_codes
         WHERE email_hash = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, [emailHash]));
    },
    async bumpAttempt(id) {
      const r = one(await query('UPDATE auth_codes SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts', [id]));
      return r ? Number(r.attempts) : null;
    },
    /** True for exactly one caller, even if two requests race. */
    async useCode(id, now) {
      return (await query(
        'UPDATE auth_codes SET used_at = $2::timestamptz WHERE id = $1 AND used_at IS NULL RETURNING id', [id, iso(now)])).length === 1;
    },

    // ----- sessions -----
    async insertSession({ tokenHash, userId, expiresAt }) {
      await query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3::timestamptz)', [tokenHash, userId, iso(expiresAt)]);
    },
    async sessionUser(tokenHash, now) {
      return one(await query(
        `SELECT u.id, u.role FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > $2::timestamptz`, [tokenHash, iso(now)]));
    },
    async deleteSession(tokenHash) {
      await query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
    /** Password reset: every device logs out. */
    async deleteSessionsOf(userId) {
      await query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    },
    async pruneSessions(userId, now) {
      await query('DELETE FROM sessions WHERE user_id = $1 AND expires_at <= $2::timestamptz', [userId, iso(now)]);
    },

    // ----- questions -----
    /** scope: public | mine | waiting. like: escaped LIKE pattern or null. beforeId: cursor or null. */
    async listQuestions({ scope, userId, category, like, beforeId, limit }) {
      const where = [];
      const params = [];
      const p = (v) => { params.push(v); return '$' + params.length; };
      if (scope === 'public') where.push('q.is_public');
      else if (scope === 'mine') where.push('q.author_id = ' + p(userId));
      else if (scope === 'waiting') where.push('NOT q.solved AND NOT EXISTS (SELECT 1 FROM answers a WHERE a.question_id = q.id)');
      else throw new Error('unknown scope');
      if (category) where.push('q.category = ' + p(category));
      if (like) { const l = p(like); where.push(`(q.title ILIKE ${l} OR q.body ILIKE ${l})`); }
      if (beforeId) where.push('q.id < ' + p(beforeId));
      const lim = p(limit);
      return query(`SELECT ${Q_COLS} FROM questions q WHERE ${where.join(' AND ')} ORDER BY q.id DESC LIMIT ${lim}`, params);
    },
    async getQuestion(id) {
      return one(await query(`SELECT ${Q_COLS} FROM questions q WHERE q.id = $1`, [id]));
    },
    /** Returns { row, created }. The same (author, requestId) returns the first question again. */
    async insertQuestion({ authorId, requestId, title, body, category, isPublic, now }) {
      const ins = await query(
        `INSERT INTO questions (author_id, request_id, title, body, category, is_public, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz)
         ON CONFLICT (author_id, request_id) DO NOTHING RETURNING id`,
        [authorId, requestId, title, body, category, isPublic, iso(now)]);
      if (ins.length) return { row: await this.getQuestion(ins[0].id), created: true };
      const ex = one(await query('SELECT id FROM questions WHERE author_id = $1 AND request_id = $2', [authorId, requestId]));
      return { row: ex ? await this.getQuestion(ex.id) : null, created: false };
    },
    async findQuestionByRequest(authorId, requestId) {
      const ex = one(await query('SELECT id FROM questions WHERE author_id = $1 AND request_id = $2', [authorId, requestId]));
      return ex ? this.getQuestion(ex.id) : null;
    },
    async updateQuestion(id, { solved, isPublic }) {
      await query(
        `UPDATE questions SET solved = COALESCE($2, solved), is_public = COALESCE($3, is_public) WHERE id = $1`,
        [id, solved ?? null, isPublic ?? null]);
      return this.getQuestion(id);
    },
    async deleteQuestion(id) {
      await query('DELETE FROM questions WHERE id = $1', [id]);
    },

    // ----- answers -----
    async listAnswers(questionId, userId) {
      return query(
        `SELECT a.id, a.question_id, a.author_id, a.author_role, a.body, a.created_at, a.edited_at,
           (SELECT count(*)::int FROM helpful h WHERE h.answer_id = a.id) AS helpful_count,
           EXISTS (SELECT 1 FROM helpful h WHERE h.answer_id = a.id AND h.user_id = $2) AS helped_by_me
         FROM answers a WHERE a.question_id = $1 ORDER BY a.created_at, a.id`, [questionId, userId ?? null]);
    },
    async getAnswer(id, userId = null) {
      return one(await query(
        `SELECT a.id, a.question_id, a.author_id, a.author_role, a.body, a.created_at, a.edited_at,
           (SELECT count(*)::int FROM helpful h WHERE h.answer_id = a.id) AS helpful_count,
           EXISTS (SELECT 1 FROM helpful h WHERE h.answer_id = a.id AND h.user_id = $2) AS helped_by_me
         FROM answers a WHERE a.id = $1`, [id, userId]));
    },
    async insertAnswer({ questionId, authorId, authorRole, requestId, body, now }) {
      const ins = await query(
        `INSERT INTO answers (question_id, author_id, author_role, request_id, body, created_at)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz)
         ON CONFLICT (author_id, request_id) DO NOTHING RETURNING id`,
        [questionId, authorId, authorRole, requestId, body, iso(now)]);
      if (ins.length) return { row: await this.getAnswer(ins[0].id, authorId), created: true };
      const ex = one(await query('SELECT id FROM answers WHERE author_id = $1 AND request_id = $2', [authorId, requestId]));
      return { row: ex ? await this.getAnswer(ex.id, authorId) : null, created: false };
    },
    async updateAnswer(id, body, now, userId) {
      await query('UPDATE answers SET body = $2, edited_at = $3::timestamptz WHERE id = $1', [id, body, iso(now)]);
      return this.getAnswer(id, userId);
    },

    // ----- helpful -----
    async setHelpful(answerId, userId, on) {
      if (on) await query('INSERT INTO helpful (answer_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [answerId, userId]);
      else await query('DELETE FROM helpful WHERE answer_id = $1 AND user_id = $2', [answerId, userId]);
      const a = await this.getAnswer(answerId, userId);
      return { helpfulCount: Number(a?.helpful_count || 0), helpedByMe: !!a?.helped_by_me };
    },
  };
}
