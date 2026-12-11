// 관리자 handlers. specs/007-admin. Both run inside api/account.js (Vercel Hobby: at most 12 functions).
//
//   /api/helper-apply   (logged-in user)
//     GET     → { role, application: {status, languages, intro, createdAt, decidedAt} | null }
//     POST    { languages, intro } → apply to be a student helper (students only, one pending at a time)
//     DELETE  → cancel my pending application
//
//   /api/admin?op=…     (staff and admin)
//     Only an admin (관리자) may give or take away the staff and admin roles; staff manage student ↔ helper.
//     GET  op=summary       → { counts }
//     GET  op=applications  [&status=pending|decided] → { items }
//     POST op=decide        { id, approve: true|false } → approve (student → helper) or reject
//     GET  op=members       → { items }  helpers and staff (no email: only its hash is stored)
//     POST op=role          { email | userId, role } → set a role (not your own)
//     GET  op=reports       → { items }  reported or hidden posts and comments of the free board
//     GET  op=guides        → { items, categories, sources, scopes }  every guide with status seed|edited|added|deleted
//     POST op=guide-save    { id?, guide } → change a guide, or add one when id is missing (id = custom.*)
//     POST op=guide-delete  { id } → a seed guide is marked deleted, an added guide is removed
//     POST op=guide-revert  { id } → a seed guide goes back to the file version (db/app_data.json)
//     POST op=moderate      { kind: post|comment, id, action: hide|restore|delete }
//                           restore also clears the reports (= "no problem")
//
// deps: { getStore() → store|null, env, now() }. store = community-store.js createPgStore (tests: fakes.mjs).

import { COOKIE_NAME, emailHash, normalizeSchoolEmail, parseCookies, tokenHash, validSecret } from './auth.js';
import { HttpError, badOrigin, fail, json, methodNotAllowed, readJson } from './http.js';
import { GUIDE_SCOPES, adminGuideList, isCustomId, newGuideId, validateGuide } from './guide-edits.js';

const MAX_BODY = 8_000;
const MAX_GUIDE_BODY = 64_000;
const guideNotFound = () => fail(404, 'guide_not_found', 'This guide does not exist.');
const guideId = (v) => (typeof v === 'string' && /^[a-z0-9_.-]{1,100}$/i.test(v) ? v : null);
export const ROLES = ['student', 'helper', 'staff', 'admin'];
/** Roles that open the admin screen. */
export const isManager = (user) => !!user && (user.role === 'staff' || user.role === 'admin');
/** Roles only an admin may give or take away. */
const HIGH = ['staff', 'admin'];
export const APP_LIMITS = { languages: 100, intro: 500, list: 100, queue: 100 };
export const MOD_ACTIONS = ['hide', 'restore', 'delete'];
export const REPORT_REASONS = ['spam', 'abuse', 'personal', 'illegal', 'other'];

const misconfigured = () => fail(503, 'server_misconfigured', 'The server is not configured yet.');
const dbDown = () => fail(503, 'db_unavailable', 'The database is not reachable right now. Please try again.');
const loginRequired = () => fail(401, 'login_required', 'Please log in first.');
const forbidden = () => fail(403, 'forbidden', 'You cannot do this.');
const badRequest = (field) => fail(400, 'bad_request', 'Some input is not valid.', field ? { field } : {});
const blockedOrigin = () => fail(403, 'bad_origin', 'Request from another site.');

const isoOrNull = (d) => (d ? new Date(d).toISOString() : null);
const parseId = (v) => (Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) ? Number(v) : null);
/** Trimmed text of 1..max characters, or null. */
const text = (v, max) => {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s.length >= 1 && s.length <= max ? s : null;
};

// ----- validation (exported for tests) -----

export function validateApplication(body) {
  const languages = text(body?.languages, APP_LIMITS.languages);
  if (!languages) return { ok: false, field: 'languages' };
  const intro = text(body?.intro, APP_LIMITS.intro);
  if (!intro) return { ok: false, field: 'intro' };
  return { ok: true, value: { languages, intro } };
}

export function validateDecision(body) {
  const id = parseId(body?.id);
  if (!id) return { ok: false, field: 'id' };
  if (typeof body.approve !== 'boolean') return { ok: false, field: 'approve' };
  return { ok: true, value: { id, approve: body.approve } };
}

export function validateRoleChange(body) {
  if (!ROLES.includes(body?.role)) return { ok: false, field: 'role' };
  if (body.userId !== undefined) {
    const userId = parseId(body.userId);
    return userId ? { ok: true, value: { userId, role: body.role } } : { ok: false, field: 'userId' };
  }
  const email = normalizeSchoolEmail(body.email);
  return email ? { ok: true, value: { email, role: body.role } } : { ok: false, field: 'email' };
}

export function validateModeration(body) {
  if (body?.kind !== 'post' && body?.kind !== 'comment') return { ok: false, field: 'kind' };
  const id = parseId(body.id);
  if (!id) return { ok: false, field: 'id' };
  if (!MOD_ACTIONS.includes(body.action)) return { ok: false, field: 'action' };
  return { ok: true, value: { kind: body.kind, id, action: body.action } };
}

// ----- views -----

export function myApplicationView(a) {
  if (!a) return null;
  return { status: a.status, languages: a.languages, intro: a.intro, createdAt: isoOrNull(a.created_at), decidedAt: isoOrNull(a.decided_at) };
}

export function applicationView(a) {
  return {
    id: Number(a.id), userId: Number(a.user_id), role: a.user_role, status: a.status,
    languages: a.languages, intro: a.intro, answerCount: Number(a.answer_count) || 0,
    createdAt: isoOrNull(a.created_at), decidedAt: isoOrNull(a.decided_at), userSince: isoOrNull(a.user_created_at),
  };
}

export function memberView(u, me) {
  return {
    id: Number(u.id), role: u.role, answerCount: Number(u.answer_count) || 0, me: Number(u.id) === Number(me.id),
    createdAt: isoOrNull(u.created_at), lastLoginAt: isoOrNull(u.last_login_at),
  };
}

export function queueItemView(r) {
  const reasons = {};
  for (const k of Array.isArray(r.reasons) ? r.reasons : []) if (REPORT_REASONS.includes(k)) reasons[k] = (reasons[k] || 0) + 1;
  return {
    kind: r.kind, id: Number(r.id), postId: Number(r.post_id), postTitle: r.post_title, body: r.body,
    createdAt: isoOrNull(r.created_at), hidden: !!r.hidden_at, hiddenAt: isoOrNull(r.hidden_at), hiddenBy: r.hidden_by || null,
    reportCount: Number(r.report_count) || 0, reasons,
  };
}

export function createAdminHandlers({ getStore, env, now = () => new Date() }) {
  async function currentUser(store, request) {
    const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
    if (!token) return null;
    return store.sessionUser(tokenHash(token), now());
  }

  /** Origin check for writes, store, user, DB errors → 503. */
  async function guarded(request, fn) {
    if (request.method !== 'GET' && badOrigin(request)) return blockedOrigin();
    const store = getStore();
    if (!store) return misconfigured();
    try {
      const user = await currentUser(store, request);
      return await fn(store, user);
    } catch (e) {
      if (e instanceof HttpError) return e.response;
      return dbDown();
    }
  }

  // ----- /api/helper-apply -----
  async function helperApply(request) {
    if (!['GET', 'POST', 'DELETE'].includes(request.method)) return methodNotAllowed();
    return guarded(request, async (store, user) => {
      if (!user) return loginRequired();
      if (request.method === 'GET') {
        return json(200, { role: user.role, application: myApplicationView(await store.myHelperApplication(user.id)) });
      }
      if (request.method === 'DELETE') {
        if (!(await store.cancelHelperApplication(user.id))) return fail(404, 'no_pending_application', 'There is no pending application.');
        return json(200, { ok: true, application: myApplicationView(await store.myHelperApplication(user.id)) });
      }
      if (user.role !== 'student') return fail(409, 'already_helper', 'You already answer questions.');
      const v = validateApplication(await readJson(request, MAX_BODY));
      if (!v.ok) return badRequest(v.field);
      const { row, created } = await store.insertHelperApplication({ userId: user.id, ...v.value, now: now() });
      return json(created ? 201 : 200, { application: myApplicationView(row), already: !created });
    });
  }

  // ----- /api/admin -----
  const OPS = {
    summary: {
      method: 'GET',
      run: async (store) => json(200, { counts: await store.adminCounts() }),
    },
    applications: {
      method: 'GET',
      run: async (store, user, p) => {
        const status = p.get('status') || 'pending';
        if (status !== 'pending' && status !== 'decided') return badRequest('status');
        const rows = await store.listHelperApplications({ status, limit: APP_LIMITS.list });
        return json(200, { items: rows.map(applicationView) });
      },
    },
    decide: {
      method: 'POST',
      run: async (store, user, p, body) => {
        const v = validateDecision(body);
        if (!v.ok) return badRequest(v.field);
        const applicant = await store.decideHelperApplication(v.value.id, v.value.approve, user.id, now());
        if (applicant === null) return fail(409, 'already_decided', 'This application was already decided or cancelled.');
        const u = await store.userById(applicant);
        return json(200, { ok: true, user: u ? { id: Number(u.id), role: u.role } : null });
      },
    },
    members: {
      method: 'GET',
      run: async (store, user) => json(200, { items: (await store.listMembers()).map((u) => memberView(u, user)) }),
    },
    role: {
      method: 'POST',
      run: async (store, user, p, body) => {
        const v = validateRoleChange(body);
        if (!v.ok) return badRequest(v.field);
        let target;
        if (v.value.userId) target = await store.userById(v.value.userId);
        else {
          if (!validSecret(env.AUTH_SECRET)) return misconfigured();
          target = await store.findUserByHash(emailHash(env.AUTH_SECRET, v.value.email));
        }
        if (!target) return fail(404, 'not_registered', 'There is no account for this email yet. Please sign up first.');
        // You cannot change your own role, so there is always at least one staff account.
        if (Number(target.id) === Number(user.id)) return fail(400, 'own_role', 'You cannot change your own role.');
        if (user.role !== 'admin' && (HIGH.includes(target.role) || HIGH.includes(v.value.role))) {
          return fail(403, 'admin_only', 'Only an admin can give or take away the staff and admin roles.');
        }
        const row = await store.setRoleById(target.id, v.value.role);
        return json(200, { user: { id: Number(row.id), role: row.role } });
      },
    },
    reports: {
      method: 'GET',
      run: async (store) => json(200, { items: (await store.moderationQueue({ limit: APP_LIMITS.queue })).map(queueItemView) }),
    },
    guides: {
      method: 'GET',
      run: async (store) => {
        const d = await store.guideAdminData();
        return json(200, {
          items: adminGuideList(d.guides, d.edits), categories: d.categories,
          sources: d.sources.map((s) => ({ id: s.id, title: s.title, titleEn: s.title_en })), scopes: GUIDE_SCOPES,
        });
      },
    },
    'guide-save': {
      method: 'POST',
      maxBody: MAX_GUIDE_BODY,
      run: async (store, user, p, body) => {
        const d = await store.guideAdminData();
        let id = null;
        if (body.id !== undefined && body.id !== null) {
          id = guideId(body.id);
          const known = id && (d.guides.some((g) => g.id === id) || d.edits.some((e) => e.id === id && !e.deleted));
          if (!known) return guideNotFound();
        }
        const v = validateGuide(body.guide, { categories: d.categories, sourceIds: new Set(d.sources.map((s) => s.id)) });
        if (!v.ok) return badRequest(v.field);
        const t = now();
        if (!id) id = newGuideId(t);
        await store.saveGuideEdit({ id, guide: v.value, deleted: false, userId: user.id, now: t });
        return json(200, { ok: true, id });
      },
    },
    'guide-delete': {
      method: 'POST',
      run: async (store, user, p, body) => {
        const id = guideId(body.id);
        const d = await store.guideAdminData();
        if (id && d.guides.some((g) => g.id === id)) {
          await store.saveGuideEdit({ id, guide: null, deleted: true, userId: user.id, now: now() });
          return json(200, { ok: true });
        }
        if (id && isCustomId(id) && (await store.removeGuideEdit(id))) return json(200, { ok: true });
        return guideNotFound();
      },
    },
    'guide-revert': {
      method: 'POST',
      run: async (store, user, p, body) => {
        const id = guideId(body.id);
        const d = await store.guideAdminData();
        if (!id || !d.guides.some((g) => g.id === id)) return guideNotFound();
        if (!(await store.removeGuideEdit(id))) return fail(409, 'guide_unchanged', 'This guide has no changes.');
        return json(200, { ok: true });
      },
    },
    moderate: {
      method: 'POST',
      run: async (store, user, p, body) => {
        const v = validateModeration(body);
        if (!v.ok) return badRequest(v.field);
        const { kind, id, action } = v.value;
        const t = now();
        if (kind === 'post') {
          const post = await store.getBoardPost(id, user.id);
          if (!post) return fail(404, 'post_not_found', 'This post is not available.');
          if (action === 'delete') await store.deleteBoardPost(id);
          else await store.setBoardPostHidden(id, action === 'hide', 'staff', t, user.id);
        } else {
          const c = await store.getBoardComment(id, user.id);
          if (!c || c.deleted_at) return fail(404, 'comment_not_found', 'This comment is not available.');
          if (action === 'delete') await store.deleteBoardComment(id);
          else await store.setBoardCommentHidden(id, action === 'hide', 'staff', t, user.id);
        }
        return json(200, { ok: true });
      },
    },
  };

  async function admin(request) {
    const p = new URL(request.url).searchParams;
    const name = p.get('op') || 'summary';
    const op = Object.hasOwn(OPS, name) ? OPS[name] : null;
    if (!op) return fail(404, 'not_found', 'Not found.');
    if (request.method !== op.method) return methodNotAllowed();
    return guarded(request, async (store, user) => {
      if (!user) return loginRequired();
      if (!isManager(user)) return forbidden();
      const body = request.method === 'POST' ? await readJson(request, op.maxBody || MAX_BODY) : null;
      return op.run(store, user, p, body);
    });
  }

  return { admin, helperApply };
}
