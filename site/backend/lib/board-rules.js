// 자유게시판 (free board) rules as pure functions: input checks, who may see or change what, and the
// shape of what the API returns. specs/005-free-board/spec.md, plan.md.
// Rows use the store's column names:
//   post    { id, author_id, title, body, category, created_at, edited_at, hidden_at, hidden_by,
//             comment_count, like_count, liked_by_me, report_count, reported_by_me }
//   comment { id, post_id, author_id, author_no, body, created_at, edited_at, hidden_at, hidden_by,
//             report_count, reported_by_me }
// user = { id, role } or null. Author ids and anything about the email never leave the server.

import { decodeCursor, encodeCursor, isAnswerer, likePattern, parseId } from './community-rules.js';

export { encodeCursor, likePattern, parseId };

export const BOARD_LIMITS = { title: 100, body: 3000, comment: 1000, query: 50, page: 20, preview: 80 };
/** Category codes (labels live in the frontend: 정보공유 / 중고거래 / 모임·친구 / 생활 / 기타). */
export const BOARD_CATEGORIES = ['info', 'market', 'meetup', 'life', 'etc'];
export const BOARD_SCOPES = ['all', 'mine', 'moderation'];
export const REPORT_REASONS = ['spam', 'abuse', 'personal', 'illegal', 'other'];
/** Reports from this many different users hide a post or comment until a moderator looks at it. */
export const REPORT_HIDE_AT = 3;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const len = (s) => Array.from(s).length;
const cleanText = (v) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : null);
const bad = (field) => ({ ok: false, field, message: `Invalid ${field}.` });

function textField(body, key, max, out, errors) {
  const v = cleanText(body[key]);
  if (v === null || !v || len(v) > max) errors.push(key);
  else out[key] = v;
}

function requestId(body, out, errors) {
  if (typeof body.requestId !== 'string' || !UUID_RE.test(body.requestId)) errors.push('requestId');
  else out.requestId = body.requestId.toLowerCase();
}

export function validatePost(body) {
  const out = {};
  const errors = [];
  requestId(body, out, errors);
  if (typeof body.category !== 'string' || !BOARD_CATEGORIES.includes(body.category)) errors.push('category');
  else out.category = body.category;
  textField(body, 'title', BOARD_LIMITS.title, out, errors);
  textField(body, 'body', BOARD_LIMITS.body, out, errors);
  return errors.length ? bad(errors[0]) : { ok: true, value: out };
}

/**
 * PATCH body: either an author edit { title?, body?, category? } (at least one) or a moderator
 * action { hidden: boolean } — not both. Returns { ok, value: { kind: 'edit'|'hide', ... } }.
 */
export function validatePostPatch(body) {
  if ('hidden' in body) {
    if (typeof body.hidden !== 'boolean' || Object.keys(body).length !== 1) return bad('hidden');
    return { ok: true, value: { kind: 'hide', hidden: body.hidden } };
  }
  const out = {};
  const errors = [];
  if ('title' in body) textField(body, 'title', BOARD_LIMITS.title, out, errors);
  if ('body' in body) textField(body, 'body', BOARD_LIMITS.body, out, errors);
  if ('category' in body) {
    if (typeof body.category !== 'string' || !BOARD_CATEGORIES.includes(body.category)) errors.push('category');
    else out.category = body.category;
  }
  if (errors.length) return bad(errors[0]);
  if (!Object.keys(out).length) return bad('title');
  return { ok: true, value: { kind: 'edit', ...out } };
}

export function validateComment(body) {
  const out = {};
  const errors = [];
  requestId(body, out, errors);
  const pid = parseId(body.postId);
  if (!pid) errors.push('postId');
  else out.postId = pid;
  if (body.parentCommentId !== undefined && body.parentCommentId !== null) {
    const parentId = parseId(body.parentCommentId);
    if (!parentId) errors.push('parentCommentId');
    else out.parentCommentId = parentId;
  }
  textField(body, 'body', BOARD_LIMITS.comment, out, errors);
  return errors.length ? bad(errors[0]) : { ok: true, value: out };
}

export function validateCommentPatch(body) {
  if ('hidden' in body) {
    if (typeof body.hidden !== 'boolean' || Object.keys(body).length !== 1) return bad('hidden');
    return { ok: true, value: { kind: 'hide', hidden: body.hidden } };
  }
  const out = {};
  const errors = [];
  textField(body, 'body', BOARD_LIMITS.comment, out, errors);
  return errors.length ? bad(errors[0]) : { ok: true, value: { kind: 'edit', ...out } };
}

/** { postId } or { commentId } (exactly one), reason from REPORT_REASONS (default 'other'). */
export function validateReport(body) {
  const hasPost = body.postId !== undefined && body.postId !== null;
  const hasComment = body.commentId !== undefined && body.commentId !== null;
  if (hasPost === hasComment) return bad('postId');
  const out = {};
  if (hasPost) {
    out.postId = parseId(body.postId);
    if (!out.postId) return bad('postId');
  } else {
    out.commentId = parseId(body.commentId);
    if (!out.commentId) return bad('commentId');
  }
  const reason = body.reason === undefined ? 'other' : body.reason;
  if (!REPORT_REASONS.includes(reason)) return bad('reason');
  out.reason = reason;
  return { ok: true, value: out };
}

/** List query from URL search params → { scope, category, q, before }. */
export function parseBoardListQuery(params) {
  const scope = params.get('scope') || 'all';
  if (!BOARD_SCOPES.includes(scope)) return bad('scope');
  const cat = params.get('cat');
  if (cat !== null && cat !== '' && !BOARD_CATEGORIES.includes(cat)) return bad('cat');
  let q = params.get('q');
  if (q !== null) {
    q = q.replace(/\u0000/g, '').trim();
    if (len(q) > BOARD_LIMITS.query) return bad('q');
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

// ----- who may do what -----

/** Staff and student helpers moderate the board (same roles that answer Q&A). */
export const isModerator = (user) => isAnswerer(user);
const isAuthor = (user, row) => !!user && row.author_id != null && row.author_id === user.id;

/** Hidden posts and comments stay visible to their author (marked) and to moderators only. */
export function canSee(user, row) {
  return !!row && (!row.hidden_at || isAuthor(user, row) || isModerator(user));
}

/** Edit and delete: the author only. */
export function canManage(user, row) {
  return !!row && isAuthor(user, row);
}

/**
 * Delete: the author, and only while it is not hidden — hidden writing (by reports or staff) waits
 * for moderator review, and deleting it would also erase its reports.
 */
export function canDelete(user, row) {
  return canManage(user, row) && !row.hidden_at;
}

export function canModerate(user) {
  return isModerator(user);
}

/** Anyone logged in may report what they can see, except their own writing. */
export function canReport(user, row) {
  return !!user && !!row && !isAuthor(user, row);
}

// ----- what the API shows -----

const iso = (t) => (t == null ? null : new Date(t).toISOString());

function preview(body) {
  const one = String(body).replace(/\s+/g, ' ').trim();
  const chars = Array.from(one);
  return chars.length > BOARD_LIMITS.preview ? chars.slice(0, BOARD_LIMITS.preview).join('') + '…' : one;
}

export function postView(p, user, { withBody = false } = {}) {
  const v = {
    id: Number(p.id),
    title: p.title,
    category: p.category,
    createdAt: iso(p.created_at),
    edited: p.edited_at != null,
    commentCount: Number(p.comment_count) || 0,
    likeCount: Number(p.like_count) || 0,
    author: 'student',
    mine: isAuthor(user, p),
    hidden: !!p.hidden_at,
  };
  if (withBody) {
    v.body = p.body;
    v.likedByMe = !!p.liked_by_me;
    v.reportedByMe = !!p.reported_by_me;
  } else {
    v.preview = preview(p.body);
  }
  if (isModerator(user)) {
    v.reportCount = Number(p.report_count) || 0;
    v.hiddenBy = p.hidden_by || null;
  }
  return v;
}

/**
 * Fallback only, for comments saved before author_no existed: the post author is 'op' (글쓴이),
 * every other commenter gets a number in order of their first *remaining* comment. New comments
 * carry a stored author_no (see commentView), which does not shift on delete or withdrawal.
 */
export function authorNumbers(post, comments) {
  const numbers = new Map();
  let next = 1;
  for (const c of [...comments].sort((a, b) => Number(a.id) - Number(b.id))) {
    if (c.author_id == null || c.author_id === post.author_id || numbers.has(c.author_id)) continue;
    numbers.set(c.author_id, next++);
  }
  return numbers;
}

/** Stored per-post label: 0 = the post author (글쓴이), n ≥ 1 = 유학생n. */
export const OP_AUTHOR_NO = 0;

/**
 * comment.author_no is assigned when someone first comments on a post and kept (store:
 * board_post_aliases), so labels stay the same after deletions and withdrawals. Rows without it
 * (older data) fall back to the computed numbers.
 */
export function commentView(c, user, post, numbers) {
  let author;
  if (c.author_no != null) {
    author = Number(c.author_no) === OP_AUTHOR_NO ? { kind: 'op' } : { kind: 'student', no: Number(c.author_no) };
  } else if (c.author_id == null) author = { kind: 'gone' };
  else if (post && c.author_id === post.author_id) author = { kind: 'op' };
  else author = { kind: 'student', no: numbers?.get(c.author_id) ?? null };
  const deleted = !!c.deleted_at;
  const moderator = isModerator(user);
  const v = {
    id: Number(c.id),
    parentId: c.parent_comment_id == null ? null : Number(c.parent_comment_id),
    body: deleted && !moderator ? '' : c.body,
    createdAt: iso(c.created_at),
    edited: c.edited_at != null,
    author: deleted && !moderator ? { kind: 'gone' } : author,
    mine: !deleted && isAuthor(user, c),
    hidden: !!c.hidden_at,
    deleted,
    reportedByMe: !deleted && !!c.reported_by_me,
  };
  if (isModerator(user)) {
    v.reportCount = Number(c.report_count) || 0;
    v.hiddenBy = c.hidden_by || null;
  }
  return v;
}
