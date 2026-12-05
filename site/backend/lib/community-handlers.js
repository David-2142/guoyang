// Q&A community and school-email login handlers. specs/004-qna-community/contracts/community-api.md
// deps: { getStore() → store|null, getMailer() → mailer|null, env, now(), secureCookie }
// store = lib/community-store.js createPgStore (tests: test/fakes.mjs createMemoryStore).

import { LIMITS, kstDay, nextKstMidnight } from './access.js';
import {
  CODE_MAX_ATTEMPTS, CODE_PURPOSES, CODE_TTL_MS, COOKIE_NAME, HOURLY_CODES, LOGIN_LOCK_MS, LOGIN_MAX_FAILS,
  PASSWORD_MAX, RESEND_MS, SESSION_TTL_MS,
  checkCode, clearCookie, emailHash, hashCode, hashPassword, newCode, newSessionToken, normalizeSchoolEmail,
  parseCookies, passwordProblem, sessionCookie, tokenHash, validSecret, verifyPassword,
} from './auth.js';
import {
  LIMITS as Q, answerView, canAnswer, canEditAnswer, canManage, canView, encodeCursor, likePattern,
  parseId, parseListQuery, questionView, validateAnswer, validateAnswerEdit, validateQuestion,
  validateQuestionPatch,
} from './community-rules.js';
import { HttpError, badOrigin, fail, json, methodNotAllowed, readJson, withCookie } from './http.js';

const MAX_BODY = 8_000;
const LANGS = ['ko', 'en', 'zh'];
const HOUR_MS = 60 * 60 * 1000;

const misconfigured = () => fail(503, 'server_misconfigured', 'The server is not configured yet.');
const dbDown = () => fail(503, 'db_unavailable', 'The database is not reachable right now. Please try again.');
const loginRequired = () => fail(401, 'login_required', 'Please log in first.');
const forbidden = () => fail(403, 'forbidden', 'You cannot do this.');
const notFound = () => fail(404, 'not_found', 'This question is not available.');
const alreadyRegistered = () => fail(409, 'already_registered', 'This email already has an account. Log in or reset the password.');
const notRegistered = () => fail(404, 'not_registered', 'There is no account for this email yet. Please sign up.');
const badRequest = (field) => fail(400, 'bad_request', 'Some input is not valid.', field ? { field } : {});

export function createCommunityHandlers({ getStore, getMailer, env, now = () => new Date(), secureCookie = true }) {
  const secret = () => env.AUTH_SECRET;

  /** Runs fn with the store, turning DB errors into 503 and body errors into their response. */
  async function guarded(fn, { needsSecret = true } = {}) {
    const store = getStore();
    if (!store || (needsSecret && !validSecret(secret()))) return misconfigured();
    try {
      return await fn(store);
    } catch (e) {
      if (e instanceof HttpError) return e.response;
      return dbDown();
    }
  }

  async function currentUser(store, request) {
    const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
    if (!token) return null;
    return store.sessionUser(tokenHash(token), now());
  }

  const params = (request) => new URL(request.url).searchParams;
  const changes = (request) => request.method !== 'GET' && request.method !== 'HEAD';
  const originBlocked = (request) => changes(request) && badOrigin(request);
  const blockedOrigin = () => fail(403, 'bad_origin', 'Request from another site.');

  // ----- POST /api/auth-code -----
  async function authCode(request) {
    if (request.method !== 'POST') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    const mailer = getMailer();
    if (!mailer) return misconfigured();
    return guarded(async (store) => {
      const body = await readJson(request, MAX_BODY);
      const email = normalizeSchoolEmail(body.email);
      if (!email) return fail(400, 'school_email_only', 'Only @kangnam.ac.kr addresses can log in.');
      const lang = LANGS.includes(body.lang) ? body.lang : 'ko';
      const purpose = CODE_PURPOSES.includes(body.purpose) ? body.purpose : 'signup';
      const t = now();
      const eh = emailHash(secret(), email);

      // A code is only for signing up once, or for resetting a forgotten password.
      const registered = Boolean((await store.accountByHash(eh))?.password_hash);
      if (purpose === 'signup' && registered) return alreadyRegistered();
      if (purpose === 'reset' && !registered) return notRegistered();

      const stats = await store.codeStats(eh, t);
      if (stats.lastAt && t - stats.lastAt < RESEND_MS) {
        return fail(429, 'resend_too_soon', 'Please wait before asking for another code.', {
          retryAfterSec: Math.ceil((RESEND_MS - (t - stats.lastAt)) / 1000),
        });
      }
      if (stats.lastHour >= HOURLY_CODES) {
        return fail(429, 'too_many_codes', 'Too many codes for this address. Try again later.', { retryAfterSec: 3600 });
      }
      const day = kstDay(t);
      const mailCount = await store.incrementUsage({ day, scope: 'all', kind: 'mail', limit: LIMITS.mail.all });
      if (mailCount === null) return fail(429, 'mail_limit', 'The service sent too many emails today. Try again tomorrow.');

      const code = newCode();
      const codeId = await store.insertCode({ emailHash: eh, codeHash: hashCode(secret(), eh, code), purpose, now: t, expiresAt: new Date(t.getTime() + CODE_TTL_MS) });
      try {
        await mailer.sendCode({ to: email, code, lang, purpose });
      } catch {
        // A failed mail does not count against the user's limits (FR-005a).
        await store.deleteCode(codeId);
        await store.decrementUsage({ day, scope: 'all', kind: 'mail' });
        return fail(503, 'mail_failed', 'The email could not be sent. Please try again in a moment.');
      }
      store.pruneCodes(new Date(t.getTime() - 24 * HOUR_MS)).catch(() => {});
      return json(200, { ok: true, expiresInSec: CODE_TTL_MS / 1000, resendAfterSec: RESEND_MS / 1000 });
    });
  }

  async function startSession(store, user, t) {
    const token = newSessionToken();
    await store.insertSession({ tokenHash: tokenHash(token), userId: user.id, expiresAt: new Date(t.getTime() + SESSION_TTL_MS) });
    store.pruneSessions(user.id, t).catch(() => {});
    return withCookie(json(200, { user: { role: user.role } }), sessionCookie(token, { secure: secureCookie }));
  }

  // ----- POST /api/auth-verify : mail code + new password → sign-up or password reset, then logged in -----
  async function authVerify(request) {
    if (request.method !== 'POST') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const body = await readJson(request, MAX_BODY);
      const email = normalizeSchoolEmail(body.email);
      if (!email || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) return badRequest('code');
      const problem = passwordProblem(body.password);
      if (problem) return fail(400, 'weak_password', 'Use 8–100 characters with both letters and numbers.', { field: 'password', reason: problem });
      const t = now();
      const eh = emailHash(secret(), email);
      const expired = () => fail(400, 'code_expired', 'This code no longer works. Please ask for a new one.');

      const c = await store.latestCode(eh);
      if (!c || c.used_at || new Date(c.expires_at) <= t || c.attempts >= CODE_MAX_ATTEMPTS) return expired();
      // Count the attempt before comparing, so parallel guesses cannot exceed the limit.
      const attempts = await store.bumpAttempt(c.id);
      if (attempts === null || attempts > CODE_MAX_ATTEMPTS) return expired();
      if (!checkCode(secret(), eh, body.code, c.code_hash)) {
        const left = CODE_MAX_ATTEMPTS - attempts;
        if (left <= 0) return expired();
        return fail(400, 'code_wrong', 'The code is not correct.', { attemptsLeft: left });
      }
      if (!(await store.useCode(c.id, t))) return expired();

      const registered = Boolean((await store.accountByHash(eh))?.password_hash);
      if (c.purpose === 'reset' && !registered) return notRegistered();
      if (c.purpose !== 'reset' && registered) return alreadyRegistered();
      const user = await store.setPassword(eh, await hashPassword(body.password), t);
      if (c.purpose === 'reset') await store.deleteSessionsOf(user.id); // a reset logs out every other device
      return startSession(store, user, t);
    });
  }

  // ----- POST /api/login : school email + password -----
  async function login(request) {
    if (request.method !== 'POST') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const body = await readJson(request, MAX_BODY);
      const invalid = () => fail(401, 'invalid_login', 'The email or password is not correct.');
      const email = normalizeSchoolEmail(body.email);
      if (!email || typeof body.password !== 'string' || !body.password || body.password.length > PASSWORD_MAX) return invalid();
      const t = now();
      const acc = await store.accountByHash(emailHash(secret(), email));
      const lockedFor = (until) => fail(429, 'login_locked', 'Too many wrong passwords. Try again later or reset your password.', {
        retryAfterSec: Math.ceil((new Date(until) - t) / 1000),
      });
      if (acc?.locked_until && new Date(acc.locked_until) > t) return lockedFor(acc.locked_until);
      // Unknown accounts still pay one scrypt run, so the answer takes as long either way.
      if (!(await verifyPassword(body.password, acc?.password_hash))) {
        if (acc?.password_hash) {
          const r = await store.loginFailed(acc.id, LOGIN_MAX_FAILS, new Date(t.getTime() + LOGIN_LOCK_MS));
          if (r?.lockedUntil && r.lockedUntil > t) return lockedFor(r.lockedUntil);
        }
        return invalid();
      }
      await store.loginOk(acc.id, t);
      return startSession(store, acc, t);
    });
  }

  // ----- POST /api/logout -----
  async function logout(request) {
    if (request.method !== 'POST') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const token = parseCookies(request.headers.get('cookie'))[COOKIE_NAME];
      if (token) await store.deleteSession(tokenHash(token));
      return withCookie(json(200, { ok: true }), clearCookie({ secure: secureCookie }));
    }, { needsSecret: false });
  }

  // ----- GET / DELETE /api/me -----
  async function me(request) {
    if (request.method !== 'GET' && request.method !== 'DELETE') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const user = await currentUser(store, request);
      if (request.method === 'GET') return json(200, { user: user ? { role: user.role } : null });
      if (!user) return loginRequired();
      const body = await readJson(request, MAX_BODY);
      if (body.confirm !== true) return badRequest('confirm');
      await store.deleteUser(user.id);
      return withCookie(json(200, { ok: true }), clearCookie({ secure: secureCookie }));
    }, { needsSecret: false });
  }

  // ----- /api/questions -----
  async function questionDetail(store, user, id) {
    const q = await store.getQuestion(id);
    if (!canView(user, q)) return notFound();
    const answers = await store.listAnswers(q.id, user?.id ?? null);
    return json(200, {
      question: questionView(q, user, { withBody: true }),
      answers: answers.map((a) => answerView(a, user)),
      can: { answer: canAnswer(user), manage: canManage(user, q) },
    });
  }

  async function questions(request) {
    if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(request.method)) return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const user = await currentUser(store, request);
      const p = params(request);

      if (request.method === 'GET') {
        if (p.has('id')) {
          const id = parseId(p.get('id'));
          return id ? questionDetail(store, user, id) : notFound();
        }
        const parsed = parseListQuery(p, await store.categories());
        if (!parsed.ok) return badRequest(parsed.field);
        const { scope, category, q, before } = parsed.value;
        if (scope !== 'public' && !user) return loginRequired();
        if (scope === 'waiting' && !canAnswer(user)) return forbidden();
        const rows = await store.listQuestions({
          scope, userId: user?.id ?? null, category, like: q ? likePattern(q) : null,
          beforeId: before?.id ?? null, limit: Q.page + 1,
        });
        const page = rows.slice(0, Q.page);
        return json(200, {
          items: page.map((r) => questionView(r, user)),
          next: rows.length > Q.page ? encodeCursor(page[page.length - 1]) : null,
        });
      }

      if (!user) return loginRequired();

      if (request.method === 'POST') {
        const body = await readJson(request, MAX_BODY);
        const v = validateQuestion(body, await store.categories());
        if (!v.ok) return badRequest(v.field);
        const again = await store.findQuestionByRequest(user.id, v.value.requestId);
        if (again) return json(200, { question: questionView(again, user, { withBody: true }) });
        const t = now();
        const day = kstDay(t);
        const scope = 'user:' + user.id;
        const used = await store.incrementUsage({ day, scope, kind: 'question', limit: LIMITS.question.user });
        if (used === null) {
          return fail(429, 'question_limit', 'You reached today\'s question limit.', { limit: LIMITS.question.user, resetsAt: nextKstMidnight(t) });
        }
        const { row, created } = await store.insertQuestion({ authorId: user.id, ...v.value, now: t });
        if (!created) await store.decrementUsage({ day, scope, kind: 'question' });
        return json(created ? 201 : 200, { question: questionView(row, user, { withBody: true }) });
      }

      const id = parseId(p.get('id'));
      const q = id ? await store.getQuestion(id) : null;
      if (!canView(user, q)) return notFound();
      if (!canManage(user, q)) return forbidden();

      if (request.method === 'PATCH') {
        const v = validateQuestionPatch(await readJson(request, MAX_BODY));
        if (!v.ok) return badRequest(v.field);
        const row = await store.updateQuestion(q.id, v.value);
        return json(200, { question: questionView(row, user, { withBody: true }) });
      }

      await store.deleteQuestion(q.id);
      return json(200, { ok: true });
    });
  }

  // ----- /api/answers -----
  async function answers(request) {
    if (request.method !== 'POST' && request.method !== 'PATCH') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const user = await currentUser(store, request);
      if (!user) return loginRequired();
      if (!canAnswer(user)) return forbidden();
      const body = await readJson(request, MAX_BODY);

      if (request.method === 'POST') {
        const v = validateAnswer(body);
        if (!v.ok) return badRequest(v.field);
        const q = await store.getQuestion(v.value.questionId);
        if (!canView(user, q)) return notFound();
        const { row, created } = await store.insertAnswer({ ...v.value, authorId: user.id, authorRole: user.role, now: now() });
        return json(created ? 201 : 200, { answer: answerView(row, user) });
      }

      const id = parseId(params(request).get('id'));
      const a = id ? await store.getAnswer(id, user.id) : null;
      if (!a) return notFound();
      if (!canEditAnswer(user, a)) return forbidden();
      const v = validateAnswerEdit(body);
      if (!v.ok) return badRequest(v.field);
      const row = await store.updateAnswer(a.id, v.value.body, now(), user.id);
      return json(200, { answer: answerView(row, user) });
    });
  }

  // ----- PUT / DELETE /api/helpful?answerId= -----
  async function helpful(request) {
    if (request.method !== 'PUT' && request.method !== 'DELETE') return methodNotAllowed();
    if (originBlocked(request)) return blockedOrigin();
    return guarded(async (store) => {
      const user = await currentUser(store, request);
      if (!user) return loginRequired();
      const id = parseId(params(request).get('answerId'));
      const a = id ? await store.getAnswer(id, user.id) : null;
      const q = a ? await store.getQuestion(a.question_id) : null;
      if (!a || !canView(user, q)) return notFound();
      return json(200, await store.setHelpful(a.id, user.id, request.method === 'PUT'));
    });
  }

  return { authCode, authVerify, login, logout, me, questions, answers, helpful };
}
