// Q&A rules as pure functions: input checks, status, who may see or change what, and the shape
// of what the API returns. specs/004-qna-community data-model.md (권한표) and contracts/community-api.md.
// Rows use the store's column names: question { id, author_id, title, body, category, is_public,
// solved, created_at, answer_count }, answer { id, question_id, author_id, author_role, body,
// created_at, edited_at, helpful_count, helped_by_me }. user = { id, role } or null.

export const LIMITS = { title: 100, body: 2000, answer: 3000, query: 50, page: 20 };
export const SCOPES = ['public', 'mine', 'waiting'];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const len = (s) => Array.from(s).length;

/** Trimmed text with NUL removed (PostgreSQL text cannot hold it), or null when not a string. */
function cleanText(v) {
  return typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : null;
}

function textField(body, key, max, out, errors) {
  const v = cleanText(body[key]);
  if (v === null || !v || len(v) > max) errors.push(key);
  else out[key] = v;
}

const bad = (field) => ({ ok: false, field, message: `Invalid ${field}.` });

export function validateQuestion(body, categories) {
  const out = {};
  const errors = [];
  if (typeof body.requestId !== 'string' || !UUID_RE.test(body.requestId)) errors.push('requestId');
  else out.requestId = body.requestId.toLowerCase();
  textField(body, 'title', LIMITS.title, out, errors);
  textField(body, 'body', LIMITS.body, out, errors);
  if (typeof body.category !== 'string' || !categories.includes(body.category)) errors.push('category');
  else out.category = body.category;
  if (typeof body.isPublic !== 'boolean') errors.push('isPublic');
  else out.isPublic = body.isPublic;
  return errors.length ? bad(errors[0]) : { ok: true, value: out };
}

export function validateAnswer(body) {
  const out = {};
  const errors = [];
  if (typeof body.requestId !== 'string' || !UUID_RE.test(body.requestId)) errors.push('requestId');
  else out.requestId = body.requestId.toLowerCase();
  const qid = parseId(body.questionId);
  if (!qid) errors.push('questionId');
  else out.questionId = qid;
  textField(body, 'body', LIMITS.answer, out, errors);
  return errors.length ? bad(errors[0]) : { ok: true, value: out };
}

export function validateAnswerEdit(body) {
  const out = {};
  const errors = [];
  textField(body, 'body', LIMITS.answer, out, errors);
  return errors.length ? bad(errors[0]) : { ok: true, value: out };
}

/** { solved?, isPublic? } — at least one boolean. */
export function validateQuestionPatch(body) {
  const out = {};
  for (const k of ['solved', 'isPublic']) {
    if (k in body) {
      if (typeof body[k] !== 'boolean') return bad(k);
      out[k] = body[k];
    }
  }
  return Object.keys(out).length ? { ok: true, value: out } : bad('solved');
}

/** Positive integer id from a number or numeric string, else null. */
export function parseId(v) {
  const s = typeof v === 'number' ? String(v) : v;
  if (typeof s !== 'string' || !/^[1-9]\d{0,15}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

// Pages go newest first by id (ids grow with creation time). The cursor is the last id shown.
export function encodeCursor(row) {
  return String(row.id);
}

export function decodeCursor(s) {
  const id = parseId(s);
  return id ? { id } : null;
}
/** List query from URL search params. Returns { ok, value: { scope, category, q, before } }. */
export function parseListQuery(params, categories) {
  const scope = params.get('scope') || 'public';
  if (!SCOPES.includes(scope)) return bad('scope');
  const cat = params.get('cat');
  if (cat !== null && cat !== '' && !categories.includes(cat)) return bad('cat');
  let q = params.get('q');
  if (q !== null) {
    q = q.replace(/\u0000/g, '').trim();
    if (len(q) > LIMITS.query) return bad('q');
    if (!q) q = null;
  }
  let before = null;
  const b = params.get('before');
  if (b) {
    before = decodeCursor(b);
    if (!before) return bad('before');
  }
  return { ok: true, value: { scope, category: cat || null, q, before } };
}

/** LIKE pattern for a plain search word: %, _ and \ match themselves. */
export function likePattern(q) {
  return '%' + q.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
}

export function questionStatus(q) {
  if (q.solved) return 'solved';
  return Number(q.answer_count) > 0 ? 'answered' : 'waiting';
}

export const isAnswerer = (user) => !!user && (user.role === 'helper' || user.role === 'staff' || user.role === 'admin');
const isAuthor = (user, row) => !!user && row.author_id != null && row.author_id === user.id;

export function canView(user, q) {
  return !!q && (q.is_public || isAuthor(user, q) || isAnswerer(user));
}

/** Solved, public/private and delete: the author only. */
export function canManage(user, q) {
  return !!q && isAuthor(user, q);
}

export function canAnswer(user) {
  return isAnswerer(user);
}

/** Own answer, and still an answerer now (a removed helper cannot edit). */
export function canEditAnswer(user, a) {
  return !!a && isAnswerer(user) && isAuthor(user, a);
}

const iso = (t) => (t == null ? null : new Date(t).toISOString());

/** What the API shows about a question. Never the author id or anything about the email. */
export function questionView(q, user, { withBody = false } = {}) {
  const v = {
    id: Number(q.id),
    title: q.title,
    category: q.category,
    status: questionStatus(q),
    isPublic: !!q.is_public,
    createdAt: iso(q.created_at),
    answerCount: Number(q.answer_count) || 0,
    author: 'student',
    mine: isAuthor(user, q),
  };
  if (withBody) v.body = q.body;
  return v;
}

export function answerView(a, user) {
  return {
    id: Number(a.id),
    body: a.body,
    authorRole: a.author_role,
    createdAt: iso(a.created_at),
    edited: a.edited_at != null,
    helpfulCount: Number(a.helpful_count) || 0,
    helpedByMe: !!a.helped_by_me,
    mine: isAuthor(user, a),
  };
}
