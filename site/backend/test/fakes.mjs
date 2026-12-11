// In-memory stand-ins for the Neon SQL tag and OpenAI, matched on the queries lib/ sends.

import { readFileSync } from 'node:fs';
import { brandRowsFromSeed, itemRowsFromSeed, sourceRowsFromSeed } from '../lib/items.js';
import { appContentFromSeed } from '../lib/app-content.js';
import { adminMemoryMethods } from './admin-fakes.mjs';
import { boardMemoryMethods } from './board-fakes.mjs';

const readSeed = (name) => JSON.parse(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
export const seed = readSeed('items.json');
export const content = appContentFromSeed(readSeed('app_data.json'), readSeed('slang_words.json'), readSeed('translations_zh.json'));

const pickCols = (rows, cols) => rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
// Rows the content queries in lib/app-content.js get back (already in display order).
const CONTENT_QUERIES = [
  ['FROM guide_categories', () => pickCols(content.guide_categories, ['name_ko', 'name_en', 'name_zh'])],
  ['FROM guides', () => content.guides.map(({ sort_order, ...g }) => g)],
  ['FROM contacts', () => content.contacts.map(({ sort_order, ...c }) => c)],
  ['FROM info_sources', () => [...content.info_sources].sort((a, b) => a.id.localeCompare(b.id))],
  ['FROM search_terms', () => pickCols(content.search_terms, ['terms'])],
  ['FROM slang_words', () => content.slang_words.map(({ sort_order, ...w }) => w)],
];
/** Rows of guide_edits the fake content query returns (tests push { id, deleted, guide }). */
export const fakeGuideEdits = [];

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length / 2;
  return Math.round(s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2);
}

function summaryRow(reports, itemId) {
  const prices = reports.filter((r) => r.item_id === itemId).map((r) => r.price_krw);
  if (!prices.length) return { count: 0, median: null, min: null, max: null };
  return { count: prices.length, median: median(prices), min: Math.min(...prices), max: Math.max(...prices) };
}

/** guideEdits(): rows for the guide_edits query (dev.mjs passes the memory store's, tests use fakeGuideEdits). */
export function createFakeSql({ failing = false, guideEdits = () => fakeGuideEdits } = {}) {
  const items = itemRowsFromSeed(seed);
  const usage = new Map();
  const reports = [];
  const queries = [];

  const sql = async (strings, ...values) => {
    const text = strings.join('$').replace(/\s+/g, ' ');
    queries.push(text);
    if (failing) throw new Error('db down');

    if (text.includes('INSERT INTO usage')) {
      const [day, scope, kind, limit] = values;
      const key = `${day}|${scope}|${kind}`;
      const current = usage.get(key);
      if (current === undefined) {
        usage.set(key, 1);
        return [{ count: 1 }];
      }
      if (current < limit) {
        usage.set(key, current + 1);
        return [{ count: current + 1 }];
      }
      return [];
    }
    if (text.includes('UPDATE usage SET count')) {
      const [day, scope, kind] = values;
      const key = `${day}|${scope}|${kind}`;
      usage.set(key, Math.max((usage.get(key) || 0) - 1, 0));
      return [];
    }
    if (text.includes('INSERT INTO price_reports')) {
      const [item_id, price_krw, shop_name, area, code_hash] = values;
      reports.push({ item_id, price_krw, shop_name, area, code_hash });
      return [];
    }
    if (text.includes('FROM price_reports WHERE item_id')) {
      return [summaryRow(reports, values[0])];
    }
    if (text.includes('FROM items i')) {
      // Neon returns jsonb as parsed objects; date as text via to_char.
      return items.map((i) => ({ ...i, ...summaryRow(reports, i.id) }));
    }
    if (text.includes('FROM price_sources')) return sourceRowsFromSeed(seed);
    if (text.includes('FROM brands')) return brandRowsFromSeed(seed);
    if (text.includes('SELECT id, name_en, name_ko, unit_en FROM items')) {
      return items.map(({ id, name_en, name_ko, unit_en }) => ({ id, name_en, name_ko, unit_en }));
    }
    if (text.includes('FROM items WHERE id')) {
      return items.some((i) => i.id === values[0]) ? [{ ok: 1 }] : [];
    }
    if (text.includes('SELECT 1 AS ok')) return [{ ok: 1 }];
    if (text.includes('FROM guide_edits')) return guideEdits();
    for (const [needle, rows] of CONTENT_QUERIES) if (text.includes(needle)) return rows();
    throw new Error(`fake sql: unhandled query: ${text}`);
  };

  return { sql, usage, reports, queries, items };
}

/** Fake OpenAI: returns `content` (object → JSON) or a scripted failure. */
export function createFakeOpenAI(behavior) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const b = typeof behavior === 'function' ? behavior(calls.length) : behavior;
    if (b.hang) {
      return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
    }
    if (b.throws) throw b.throws;
    if (b.status && b.status !== 200) return new Response('{"error":{}}', { status: b.status });
    const content = typeof b.content === 'string' ? b.content : JSON.stringify(b.content);
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { fetch, calls };
}

export const gimbapSingle = {
  kind: 'single',
  candidates: [{ itemId: 'gimbap', confidence: 0.92 }],
  dishNameEn: 'Gimbap',
  menuLines: [],
};

export function post(path, body, code) {
  const headers = { 'Content-Type': 'application/json' };
  if (code !== undefined) headers['X-Access-Code'] = code;
  return new Request(`https://example.test${path}`, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** 1x1 JPEG-ish base64 payload (content is not decoded by the server). */
export const TINY_IMAGE = Buffer.from('fake-jpeg-bytes').toString('base64');

// ----- Q&A community (specs/004-qna-community) -----

/**
 * In-memory twin of lib/community-store.js createPgStore: same methods, same row shapes.
 * `roleFor(emailHash)` lets `dev.mjs --fake` give staff/helper roles to test addresses.
 */
export function createMemoryStore({ categories = content.guide_categories.map((c) => c.name_ko), roleFor = () => 'student' } = {}) {
  const db = { users: [], codes: [], sessions: [], questions: [], answers: [], helpful: [], usage: new Map() };
  let seq = 0;
  const id = () => ++seq;
  const t = (d) => new Date(d).getTime();
  const newUser = (h, role, now) => ({ id: id(), email_hash: h, role, password_hash: null, failed_logins: 0, locked_until: null, created_at: new Date(now), last_login_at: null });
  const answerCount = (qid) => db.answers.filter((a) => a.question_id === qid).length;
  const qRow = (q) => (q ? { ...q, answer_count: answerCount(q.id) } : null);
  const aRow = (a, userId) => (a ? {
    ...a,
    helpful_count: db.helpful.filter((h) => h.answer_id === a.id).length,
    helped_by_me: userId != null && db.helpful.some((h) => h.answer_id === a.id && h.user_id === userId),
  } : null);
  const iLike = (text, like) => {
    const re = new RegExp('^' + like.replace(/\\(.)|([%_])|([.*+?^${}()|[\]])/g, (m, esc, wild, meta) =>
      esc !== undefined ? esc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : wild === '%' ? '[\\s\\S]*' : wild === '_' ? '[\\s\\S]' : '\\' + meta) + '$', 'i');
    return re.test(text);
  };

  const board = boardMemoryMethods(db, id); // 자유게시판 (specs/005)

  return {
    db,
    ...board,
    ...adminMemoryMethods(db, id), // 관리자 (specs/007)
    async incrementUsage({ day, scope, kind, limit }) {
      const key = `${day}|${scope}|${kind}`;
      const cur = db.usage.get(key) || 0;
      if (cur >= limit) return null;
      db.usage.set(key, cur + 1);
      return cur + 1;
    },
    async decrementUsage({ day, scope, kind }) {
      const key = `${day}|${scope}|${kind}`;
      db.usage.set(key, Math.max((db.usage.get(key) || 0) - 1, 0));
    },
    async categories() { return [...categories]; },

    async findUserByHash(h) {
      const u = db.users.find((x) => x.email_hash === h);
      return u ? { id: u.id, role: u.role } : null;
    },
    async accountByHash(h) {
      const u = db.users.find((x) => x.email_hash === h);
      return u ? { id: u.id, role: u.role, password_hash: u.password_hash, failed_logins: u.failed_logins, locked_until: u.locked_until } : null;
    },
    async setPassword(h, passwordHash, now) {
      let u = db.users.find((x) => x.email_hash === h);
      if (!u) db.users.push(u = newUser(h, roleFor(h), now));
      Object.assign(u, { password_hash: passwordHash, last_login_at: new Date(now), failed_logins: 0, locked_until: null });
      return { id: u.id, role: u.role };
    },
    async loginFailed(userId, max, lockUntil) {
      const u = db.users.find((x) => x.id === userId);
      if (!u) return null;
      if (u.failed_logins + 1 >= max) { u.failed_logins = 0; u.locked_until = new Date(lockUntil); }
      else u.failed_logins += 1;
      return { failedLogins: u.failed_logins, lockedUntil: u.locked_until };
    },
    async loginOk(userId, now) {
      const u = db.users.find((x) => x.id === userId);
      if (u) Object.assign(u, { failed_logins: 0, locked_until: null, last_login_at: new Date(now) });
    },
    async setRole(h, role) {
      let u = db.users.find((x) => x.email_hash === h);
      if (!u) db.users.push(u = newUser(h, role, new Date()));
      u.role = role;
      return { id: u.id, role: u.role };
    },
    async deleteUser(userId) {
      const gone = new Set(db.questions.filter((q) => q.author_id === userId && !q.is_public).map((q) => q.id));
      db.questions = db.questions.filter((q) => !gone.has(q.id));
      const goneAnswers = new Set(db.answers.filter((a) => gone.has(a.question_id)).map((a) => a.id));
      db.answers = db.answers.filter((a) => !goneAnswers.has(a.id));
      db.helpful = db.helpful.filter((h) => h.user_id !== userId && !goneAnswers.has(h.answer_id));
      db.sessions = db.sessions.filter((s) => s.user_id !== userId);
      for (const q of db.questions) if (q.author_id === userId) q.author_id = null;
      for (const a of db.answers) if (a.author_id === userId) a.author_id = null;
      board.boardForgetUser(userId);
      db.helperApps = db.helperApps.filter((a) => a.user_id !== userId);
      db.users = db.users.filter((u) => u.id !== userId);
    },

    async codeStats(h, now) {
      const mine = db.codes.filter((c) => c.email_hash === h);
      const lastAt = mine.length ? new Date(Math.max(...mine.map((c) => t(c.created_at)))) : null;
      const lastHour = mine.filter((c) => t(c.created_at) > t(now) - 3600_000).length;
      return { lastAt, lastHour };
    },
    async insertCode({ emailHash, codeHash, purpose, now, expiresAt }) {
      const c = { id: id(), email_hash: emailHash, code_hash: codeHash, purpose, created_at: new Date(now), expires_at: new Date(expiresAt), attempts: 0, used_at: null };
      db.codes.push(c);
      return c.id;
    },
    async deleteCode(cid) { db.codes = db.codes.filter((c) => c.id !== cid); },
    async pruneCodes(before) { db.codes = db.codes.filter((c) => t(c.created_at) >= t(before)); },
    async latestCode(h) {
      const mine = db.codes.filter((c) => c.email_hash === h).sort((a, b) => t(b.created_at) - t(a.created_at) || b.id - a.id);
      return mine[0] ? { ...mine[0] } : null;
    },
    async bumpAttempt(cid) {
      const c = db.codes.find((x) => x.id === cid);
      if (!c) return null;
      c.attempts += 1;
      return c.attempts;
    },
    async useCode(cid, now) {
      const c = db.codes.find((x) => x.id === cid);
      if (!c || c.used_at) return false;
      c.used_at = new Date(now);
      return true;
    },

    async insertSession({ tokenHash, userId, expiresAt }) {
      db.sessions.push({ token_hash: tokenHash, user_id: userId, expires_at: new Date(expiresAt) });
    },
    async sessionUser(tokenHash, now) {
      const s = db.sessions.find((x) => x.token_hash === tokenHash && t(x.expires_at) > t(now));
      const u = s && db.users.find((x) => x.id === s.user_id);
      return u ? { id: u.id, role: u.role } : null;
    },
    async deleteSession(tokenHash) { db.sessions = db.sessions.filter((s) => s.token_hash !== tokenHash); },
    async deleteSessionsOf(userId) { db.sessions = db.sessions.filter((s) => s.user_id !== userId); },
    async pruneSessions(userId, now) { db.sessions = db.sessions.filter((s) => s.user_id !== userId || t(s.expires_at) > t(now)); },

    async listQuestions({ scope, userId, category, like, beforeId, limit }) {
      return db.questions
        .filter((q) => (scope === 'public' ? q.is_public : scope === 'mine' ? q.author_id === userId : !q.solved && answerCount(q.id) === 0))
        .filter((q) => !category || q.category === category)
        .filter((q) => !like || iLike(q.title, like) || iLike(q.body, like))
        .filter((q) => !beforeId || q.id < beforeId)
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map(qRow);
    },
    async getQuestion(qid) { return qRow(db.questions.find((q) => q.id === qid)); },
    async insertQuestion({ authorId, requestId, title, body, category, isPublic, now }) {
      const ex = db.questions.find((q) => q.author_id === authorId && q.request_id === requestId);
      if (ex) return { row: qRow(ex), created: false };
      if (!categories.includes(category)) throw new Error('foreign key: category');
      const q = { id: id(), author_id: authorId, request_id: requestId, title, body, category, is_public: isPublic, solved: false, created_at: new Date(now) };
      db.questions.push(q);
      return { row: qRow(q), created: true };
    },
    async findQuestionByRequest(authorId, requestId) {
      return qRow(db.questions.find((q) => q.author_id === authorId && q.request_id === requestId));
    },
    async updateQuestion(qid, { solved, isPublic }) {
      const q = db.questions.find((x) => x.id === qid);
      if (solved !== undefined) q.solved = solved;
      if (isPublic !== undefined) q.is_public = isPublic;
      return qRow(q);
    },
    async deleteQuestion(qid) {
      const gone = new Set(db.answers.filter((a) => a.question_id === qid).map((a) => a.id));
      db.questions = db.questions.filter((q) => q.id !== qid);
      db.answers = db.answers.filter((a) => !gone.has(a.id));
      db.helpful = db.helpful.filter((h) => !gone.has(h.answer_id));
    },

    async listAnswers(qid, userId) {
      return db.answers.filter((a) => a.question_id === qid).sort((a, b) => a.id - b.id).map((a) => aRow(a, userId));
    },
    async getAnswer(aid, userId = null) { return aRow(db.answers.find((a) => a.id === aid), userId); },
    async insertAnswer({ questionId, authorId, authorRole, requestId, body, now }) {
      const ex = db.answers.find((a) => a.author_id === authorId && a.request_id === requestId);
      if (ex) return { row: aRow(ex, authorId), created: false };
      const a = { id: id(), question_id: questionId, author_id: authorId, author_role: authorRole, request_id: requestId, body, created_at: new Date(now), edited_at: null };
      db.answers.push(a);
      return { row: aRow(a, authorId), created: true };
    },
    async updateAnswer(aid, body, now, userId) {
      const a = db.answers.find((x) => x.id === aid);
      a.body = body;
      a.edited_at = new Date(now);
      return aRow(a, userId);
    },
    async setHelpful(answerId, userId, on) {
      const has = db.helpful.some((h) => h.answer_id === answerId && h.user_id === userId);
      if (on && !has) db.helpful.push({ answer_id: answerId, user_id: userId });
      if (!on) db.helpful = db.helpful.filter((h) => !(h.answer_id === answerId && h.user_id === userId));
      const a = aRow(db.answers.find((x) => x.id === answerId), userId);
      return { helpfulCount: a.helpful_count, helpedByMe: a.helped_by_me };
    },
  };
}

/** Records sent mails; `fail: true` makes sendCode throw like an SMTP error. */
export function createFakeMailer({ fail = false } = {}) {
  const sent = [];
  return {
    sent,
    fail,
    async sendCode(m) {
      if (this.fail) throw new Error('smtp down');
      sent.push(m);
    },
  };
}