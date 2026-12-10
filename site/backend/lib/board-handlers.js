// 자유게시판 handler: one Vercel function (api/board.js) for posts, comments, likes and reports,
// because the Hobby plan allows at most 12 functions. specs/005-free-board/plan.md (API)
//   GET    /api/board[?scope=&cat=&q=&before=]   list (no login needed)
//   GET    /api/board?id=                        post + comments (no login needed)
//   POST   /api/board                            new post
//   PATCH  /api/board?id=                        author edit { title?, body?, category? } | moderator { hidden }
//   DELETE /api/board?id=                        author delete
//   POST   /api/board?action=comment             new comment { requestId, postId, body }
//   PATCH  /api/board?action=comment&id=         author edit { body } | moderator { hidden }
//   DELETE /api/board?action=comment&id=         author delete
//   PUT / DELETE /api/board?action=like&id=      like / unlike a post (one per user)
//   POST   /api/board?action=report              { postId } | { commentId }, reason
// deps: { getStore() → store|null, now() }. store = community-store.js createPgStore (tests: fakes.mjs).

import { LIMITS, kstDay, nextKstMidnight } from './access.js';
import { COOKIE_NAME, parseCookies, tokenHash } from './auth.js';
import {
  BOARD_LIMITS, REPORT_HIDE_AT, authorNumbers, canDelete, canManage, canModerate, canReport, canSee, commentView,
  encodeCursor, isModerator, likePattern, parseBoardListQuery, parseId, postView, validateComment,
  validateCommentPatch, validatePost, validatePostPatch, validateReport,
} from './board-rules.js';
import { HttpError, badOrigin, fail, json, methodNotAllowed, readJson } from './http.js';

const MAX_BODY = 16_000;

const misconfigured = () => fail(503, 'server_misconfigured', 'The server is not configured yet.');
const dbDown = () => fail(503, 'db_unavailable', 'The database is not reachable right now. Please try again.');
const loginRequired = () => fail(401, 'login_required', 'Please log in first.');
const forbidden = () => fail(403, 'forbidden', 'You cannot do this.');
const notFound = () => fail(404, 'post_not_found', 'This post is not available.');
const commentNotFound = () => fail(404, 'comment_not_found', 'This comment is not available.');
const badRequest = (field) => fail(400, 'bad_request', 'Some input is not valid.', field ? { field } : {});
const blockedOrigin = () => fail(403, 'bad_origin', 'Request from another site.');
const underReview = () => fail(409, 'board_under_review', 'Hidden writing cannot be deleted until a moderator has reviewed it.');
const requestReused = () => fail(409, 'request_reused', 'This request id was already used for another comment.');

export function createBoardHandlers({ getStore, now = () => new Date() }) {
  async function currentUser(store, request) {
    const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
    if (!token) return null;
    return store.sessionUser(tokenHash(token), now());
  }

  /** Daily limit per account. Returns null when allowed, else the 429 response. */
  async function useQuota(store, user, kind, limit, code, t) {
    const used = await store.incrementUsage({ day: kstDay(t), scope: 'user:' + user.id, kind, limit });
    if (used !== null) return null;
    return fail(429, code, 'You reached today\'s limit.', { limit, resetsAt: nextKstMidnight(t) });
  }
  const refund = (store, user, kind, t) => store.decrementUsage({ day: kstDay(t), scope: 'user:' + user.id, kind });

  async function detail(store, user, id) {
    const p = await store.getBoardPost(id, user?.id ?? null);
    if (!canSee(user, p)) return notFound();
    const all = await store.listBoardComments(p.id, user?.id ?? null);
    const numbers = authorNumbers(p, all);
    const byId = new Map(all.map((c) => [Number(c.id), c]));
    const visibleIds = new Set(all.filter((c) => canSee(user, c)).map((c) => Number(c.id)));
    const visible = all.filter((c) => {
      if (!visibleIds.has(Number(c.id))) return false;
      if (c.parent_comment_id != null) {
        const parent = byId.get(Number(c.parent_comment_id));
        return !!parent && visibleIds.has(Number(parent.id));
      }
      if (c.deleted_at) return all.some((reply) => Number(reply.parent_comment_id) === Number(c.id) && visibleIds.has(Number(reply.id)));
      return true;
    });
    return json(200, {
      post: postView(p, user, { withBody: true }),
      comments: visible.map((c) => commentView(c, user, p, numbers)),
      can: { comment: !!user, manage: canManage(user, p), moderate: canModerate(user), report: canReport(user, p) },
    });
  }

  // ----- posts -----
  async function posts(request, store, user, p) {
    if (request.method === 'GET') {
      if (p.has('id')) {
        const id = parseId(p.get('id'));
        return id ? detail(store, user, id) : notFound();
      }
      const parsed = parseBoardListQuery(p);
      if (!parsed.ok) return badRequest(parsed.field);
      const { scope, category, q, before } = parsed.value;
      if (scope !== 'all' && !user) return loginRequired();
      if (scope === 'moderation' && !isModerator(user)) return forbidden();
      const rows = await store.listBoardPosts({
        scope, userId: user?.id ?? null, moderator: isModerator(user), category,
        like: q ? likePattern(q) : null, beforeId: before?.id ?? null, limit: BOARD_LIMITS.page + 1,
      });
      const page = rows.slice(0, BOARD_LIMITS.page);
      return json(200, {
        items: page.map((r) => postView(r, user)),
        next: rows.length > BOARD_LIMITS.page ? encodeCursor(page[page.length - 1]) : null,
      });
    }

    if (!user) return loginRequired();

    if (request.method === 'POST') {
      const v = validatePost(await readJson(request, MAX_BODY));
      if (!v.ok) return badRequest(v.field);
      const again = await store.findBoardPostByRequest(user.id, v.value.requestId);
      if (again) return json(200, { post: postView(again, user, { withBody: true }) });
      const t = now();
      const limited = await useQuota(store, user, 'board_post', LIMITS.boardPost.user, 'board_post_limit', t);
      if (limited) return limited;
      const { row, created } = await store.insertBoardPost({ authorId: user.id, ...v.value, now: t });
      if (!created) await refund(store, user, 'board_post', t);
      return json(created ? 201 : 200, { post: postView(row, user, { withBody: true }) });
    }

    const id = parseId(p.get('id'));
    const post = id ? await store.getBoardPost(id, user.id) : null;
    if (!canSee(user, post)) return notFound();

    if (request.method === 'PATCH') {
      const v = validatePostPatch(await readJson(request, MAX_BODY));
      if (!v.ok) return badRequest(v.field);
      if (v.value.kind === 'hide') {
        if (!canModerate(user)) return forbidden();
        const row = await store.setBoardPostHidden(post.id, v.value.hidden, 'staff', now(), user.id);
        return json(200, { post: postView(row, user, { withBody: true }) });
      }
      if (!canManage(user, post)) return forbidden();
      const { kind, ...change } = v.value;
      const row = await store.updateBoardPost(post.id, change, now(), user.id);
      return json(200, { post: postView(row, user, { withBody: true }) });
    }

    // DELETE (not while hidden: the reports must stay for moderator review)
    if (!canManage(user, post)) return forbidden();
    if (!canDelete(user, post)) return underReview();
    await store.deleteBoardPost(post.id);
    return json(200, { ok: true });
  }

  // ----- comments -----
  async function comments(request, store, user, p) {
    if (!user) return loginRequired();
    if (request.method === 'POST') {
      const v = validateComment(await readJson(request, MAX_BODY));
      if (!v.ok) return badRequest(v.field);
      const post = await store.getBoardPost(v.value.postId, user.id);
      if (!canSee(user, post)) return notFound();
      const parentCommentId = v.value.parentCommentId ?? null;
      if (parentCommentId != null) {
        const parent = await store.getBoardComment(parentCommentId, user.id);
        if (!canSee(user, parent) || Number(parent.post_id) !== Number(post.id) || parent.hidden_at || parent.deleted_at) return commentNotFound();
        if (parent.parent_comment_id != null) return badRequest('parentCommentId');
      }
      // A retry is idempotent only for the same post and parent thread, and is checked before quota.
      const again = await store.findBoardCommentByRequest(user.id, v.value.requestId, user.id);
      if (again) {
        if (Number(again.post_id) !== Number(post.id) || Number(again.parent_comment_id ?? 0) !== Number(parentCommentId ?? 0)) return requestReused();
        const numbers = authorNumbers(post, await store.listBoardComments(post.id, user.id));
        return json(200, { comment: commentView(again, user, post, numbers) });
      }
      const t = now();
      const limited = await useQuota(store, user, 'board_comment', LIMITS.boardComment.user, 'board_comment_limit', t);
      if (limited) return limited;
      const { row, created } = await store.insertBoardComment({ ...v.value, parentCommentId, authorId: user.id, now: t });
      if (!created) await refund(store, user, 'board_comment', t);
      if (!created && (!row || Number(row.post_id) !== Number(post.id) || Number(row.parent_comment_id ?? 0) !== Number(parentCommentId ?? 0))) return requestReused();
      const numbers = authorNumbers(post, await store.listBoardComments(post.id, user.id));
      return json(created ? 201 : 200, { comment: commentView(row, user, post, numbers) });
    }

    const id = parseId(p.get('id'));
    const c = id ? await store.getBoardComment(id, user.id) : null;
    const post = c ? await store.getBoardPost(c.post_id, user.id) : null;
    if (!canSee(user, c) || !canSee(user, post) || c.deleted_at) return commentNotFound();

    if (request.method === 'PATCH') {
      const v = validateCommentPatch(await readJson(request, MAX_BODY));
      if (!v.ok) return badRequest(v.field);
      let row;
      if (v.value.kind === 'hide') {
        if (!canModerate(user)) return forbidden();
        row = await store.setBoardCommentHidden(c.id, v.value.hidden, 'staff', now(), user.id);
      } else {
        if (!canManage(user, c)) return forbidden();
        row = await store.updateBoardComment(c.id, v.value.body, now(), user.id);
      }
      const numbers = authorNumbers(post, await store.listBoardComments(post.id, user.id));
      return json(200, { comment: commentView(row, user, post, numbers) });
    }

    // DELETE (not while hidden: the reports must stay for moderator review)
    if (!canManage(user, c)) return forbidden();
    if (!canDelete(user, c)) return underReview();
    await store.deleteBoardComment(c.id);
    return json(200, { ok: true });
  }

  // ----- likes -----
  async function like(request, store, user, p) {
    if (!user) return loginRequired();
    const id = parseId(p.get('id'));
    const post = id ? await store.getBoardPost(id, user.id) : null;
    if (!canSee(user, post)) return notFound();
    return json(200, await store.setBoardLike(post.id, user.id, request.method === 'PUT'));
  }

  // ----- reports -----
  async function report(request, store, user) {
    if (!user) return loginRequired();
    const v = validateReport(await readJson(request, MAX_BODY));
    if (!v.ok) return badRequest(v.field);
    const t = now();
    let target;
    let postId;
    if (v.value.commentId) {
      target = await store.getBoardComment(v.value.commentId, user.id);
      const post = target ? await store.getBoardPost(target.post_id, user.id) : null;
      if (!canSee(user, target) || !canSee(user, post) || target.deleted_at) return commentNotFound();
      postId = post.id;
    } else {
      target = await store.getBoardPost(v.value.postId, user.id);
      if (!canSee(user, target)) return notFound();
      postId = target.id;
    }
    if (!canReport(user, target)) return fail(400, 'own_content', 'You cannot report your own writing.');
    const { created, count } = await store.addBoardReport({
      postId, commentId: v.value.commentId ?? null, userId: user.id, reason: v.value.reason, now: t,
    });
    let hidden = !!target.hidden_at;
    if (created && !hidden && count >= REPORT_HIDE_AT) {
      if (v.value.commentId) await store.setBoardCommentHidden(target.id, true, 'reports', t, user.id);
      else await store.setBoardPostHidden(target.id, true, 'reports', t, user.id);
      hidden = true;
    }
    return json(created ? 201 : 200, { ok: true, already: !created, hidden });
  }

  const ROUTES = {
    post: { methods: ['GET', 'POST', 'PATCH', 'DELETE'], run: posts },
    comment: { methods: ['POST', 'PATCH', 'DELETE'], run: comments },
    like: { methods: ['PUT', 'DELETE'], run: like },
    report: { methods: ['POST'], run: report },
  };

  async function board(request) {
    const p = new URL(request.url).searchParams;
    const name = p.get('action') || 'post';
    const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
    if (!route) return fail(404, 'not_found', 'Not found.');
    if (!route.methods.includes(request.method)) return methodNotAllowed();
    if (request.method !== 'GET' && badOrigin(request)) return blockedOrigin();
    const store = getStore();
    if (!store) return misconfigured();
    try {
      const user = await currentUser(store, request);
      return await route.run(request, store, user, p);
    } catch (e) {
      if (e instanceof HttpError) return e.response;
      return dbDown();
    }
  }

  return { board };
}
