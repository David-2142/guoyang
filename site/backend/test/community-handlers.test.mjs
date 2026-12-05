// Q&A + login handlers against the in-memory store and a fake mailer. specs/004-qna-community
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createCommunityHandlers } from '../lib/community-handlers.js';
import { createFakeMailer, createMemoryStore } from './fakes.mjs';

const SECRET = 's'.repeat(40);
const BASE = 'https://app.test';
const PW = 'pass1234';

function setup({ env = {}, mailer = createFakeMailer(), store = createMemoryStore(), noStore = false, noMailer = false } = {}) {
  let clock = new Date('2026-12-05T03:00:00Z');
  const h = createCommunityHandlers({
    getStore: () => (noStore ? null : store),
    getMailer: () => (noMailer ? null : mailer),
    env: { AUTH_SECRET: SECRET, ...env },
    now: () => new Date(clock),
  });
  const advance = (ms) => { clock = new Date(clock.getTime() + ms); };
  return { h, store, mailer, advance };
}

function req(method, path, { body, cookie, origin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  return new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function call(fn, ...args) {
  const res = await fn(req(...args));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text, cookie: res.headers.get('set-cookie') };
}

/** Signs up through the real mail-code flow (password PW) and returns the session cookie. */
async function login(ctx, email) {
  const r = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email, lang: 'ko' } });
  assert.equal(r.status, 200, r.text);
  const code = ctx.mailer.sent.at(-1).code;
  const v = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email, code, password: PW } });
  assert.equal(v.status, 200, v.text);
  ctx.advance(61_000); // next code request for any address is allowed
  return v.cookie.split(';')[0];
}

const question = (over = {}) => ({ requestId: randomUUID(), title: '세탁실 몇 시까지?', body: '늦게 빨래하고 싶어요.', category: '주거', isPublic: true, ...over });

// ---------- login (US2) ----------

test('auth-code: school email only, no code in the response, mail sent in the chosen language', async () => {
  const ctx = setup();
  const bad = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'me@gmail.com' } });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'school_email_only');
  assert.equal(ctx.mailer.sent.length, 0);

  const ok = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: ' Me@Kangnam.ac.kr ', lang: 'zh' } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { ok: true, expiresInSec: 600, resendAfterSec: 60 });
  assert.equal(ctx.mailer.sent.length, 1);
  assert.equal(ctx.mailer.sent[0].to, 'me@kangnam.ac.kr');
  assert.equal(ctx.mailer.sent[0].lang, 'zh');
  assert.ok(!ok.text.includes(ctx.mailer.sent[0].code), 'code must not be in the response');
  assert.ok(!JSON.stringify(ctx.store.db).includes('me@kangnam.ac.kr'), 'email must not be stored');
});

test('auth-code: 1 per minute, 5 per hour, failed mail does not count', async () => {
  const ctx = setup();
  const send = () => call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
  assert.equal((await send()).status, 200);
  const soon = await send();
  assert.equal(soon.status, 429);
  assert.equal(soon.body.error.code, 'resend_too_soon');
  assert.ok(soon.body.error.retryAfterSec > 0 && soon.body.error.retryAfterSec <= 60);
  for (let i = 0; i < 4; i++) { ctx.advance(61_000); assert.equal((await send()).status, 200); }
  ctx.advance(61_000);
  const hourly = await send();
  assert.equal(hourly.status, 429);
  assert.equal(hourly.body.error.code, 'too_many_codes');

  const ctx2 = setup({ mailer: createFakeMailer({ fail: true }) });
  const failed = await call(ctx2.h.authCode, 'POST', '/api/auth-code', { body: { email: 'b@kangnam.ac.kr' } });
  assert.equal(failed.status, 503);
  assert.equal(failed.body.error.code, 'mail_failed');
  assert.equal(ctx2.store.db.codes.length, 0);
  ctx2.mailer.fail = false;
  assert.equal((await call(ctx2.h.authCode, 'POST', '/api/auth-code', { body: { email: 'b@kangnam.ac.kr' } })).status, 200, 'retry right away is allowed');
});

test('auth-code: service-wide daily mail limit', async () => {
  const ctx = setup();
  ctx.store.db.usage.set('2026-12-05|all|mail', 300);
  const r = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
  assert.equal(r.status, 429);
  assert.equal(r.body.error.code, 'mail_limit');
  assert.equal(ctx.mailer.sent.length, 0);
});

test('auth-verify: right code logs in with an HttpOnly cookie; /api/me then knows the user', async () => {
  const ctx = setup();
  const cookie = await login(ctx, 's1@kangnam.ac.kr');
  assert.match(cookie, /^sid=.{40,}$/);
  const me = await call(ctx.h.me, 'GET', '/api/me', { cookie });
  assert.deepEqual(me.body, { user: { role: 'student' } });
  assert.deepEqual((await call(ctx.h.me, 'GET', '/api/me')).body, { user: null });
});

test('auth-verify: wrong codes count down, 5 wrong → expired even with the right code', async () => {
  const ctx = setup();
  await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
  const code = ctx.mailer.sent[0].code;
  const wrong = code === '000000' ? '111111' : '000000';
  for (let left = 4; left >= 1; left--) {
    const r = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code: wrong, password: PW } });
    assert.equal(r.body.error.code, 'code_wrong');
    assert.equal(r.body.error.attemptsLeft, left);
  }
  const fifth = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code: wrong, password: PW } });
  assert.equal(fifth.body.error.code, 'code_expired');
  const right = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code, password: PW } });
  assert.equal(right.status, 400);
  assert.equal(right.body.error.code, 'code_expired');
});

test('auth-verify: codes expire after 10 minutes and work only once', async () => {
  const ctx = setup();
  await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
  ctx.advance(10 * 60_000 + 1);
  const late = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code: ctx.mailer.sent[0].code, password: PW } });
  assert.equal(late.body.error.code, 'code_expired');

  await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
  const code = ctx.mailer.sent[1].code;
  assert.equal((await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code, password: PW } })).status, 200);
  const again = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code, password: PW } });
  assert.equal(again.body.error.code, 'code_expired');
  const malformed = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code: '12ab56', password: PW } });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'bad_request');
});

test('logout ends the session; cookies from another site are refused', async () => {
  const ctx = setup();
  const cookie = await login(ctx, 's1@kangnam.ac.kr');
  const cross = await call(ctx.h.logout, 'POST', '/api/logout', { cookie, origin: 'https://evil.test' });
  assert.equal(cross.status, 403);
  assert.equal(cross.body.error.code, 'bad_origin');
  const out = await call(ctx.h.logout, 'POST', '/api/logout', { cookie, origin: BASE });
  assert.equal(out.status, 200);
  assert.match(out.cookie, /^sid=;.*Max-Age=0/);
  assert.deepEqual((await call(ctx.h.me, 'GET', '/api/me', { cookie })).body, { user: null });
});

test('sessions expire after 30 days', async () => {
  const ctx = setup();
  const cookie = await login(ctx, 's1@kangnam.ac.kr');
  ctx.advance(30 * 24 * 3600_000);
  assert.deepEqual((await call(ctx.h.me, 'GET', '/api/me', { cookie })).body, { user: null });
});

test('missing configuration → 503 and no code shown anywhere (FR-005a)', async () => {
  for (const opts of [{ noMailer: true }, { env: { AUTH_SECRET: '' } }, { noStore: true }]) {
    const ctx = setup(opts);
    const r = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
    assert.equal(r.status, 503, JSON.stringify(opts));
    assert.equal(r.body.error.code, 'server_misconfigured');
  }
});

// ---------- sign up once, then email + password ----------

const pwLogin = (ctx, email, password) => call(ctx.h.login, 'POST', '/api/login', { body: { email, password } });

test('sign-up is once: a second sign-up code is refused, login works with the password only', async () => {
  const ctx = setup();
  await login(ctx, 'me@kangnam.ac.kr');
  const again = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'me@kangnam.ac.kr', purpose: 'signup' } });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'already_registered');
  assert.equal(ctx.mailer.sent.length, 1, 'no second mail');

  const ok = await pwLogin(ctx, 'Me@Kangnam.ac.kr', PW);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { user: { role: 'student' } });
  assert.match(ok.cookie, /^sid=.+HttpOnly/);
  const me = await call(ctx.h.me, 'GET', '/api/me', { cookie: ok.cookie.split(';')[0] });
  assert.deepEqual(me.body, { user: { role: 'student' } });
  assert.ok(!JSON.stringify(ctx.store.db.users).includes(PW), 'password is stored only as a hash');
});

test('password login: wrong password and unknown email look the same; 5 wrong → locked 15 min', async () => {
  const ctx = setup();
  await login(ctx, 'me@kangnam.ac.kr');
  const unknown = await pwLogin(ctx, 'nobody@kangnam.ac.kr', PW);
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error.code, 'invalid_login');
  assert.equal((await pwLogin(ctx, 'me@gmail.com', PW)).body.error.code, 'invalid_login');
  for (let i = 0; i < 4; i++) {
    const r = await pwLogin(ctx, 'me@kangnam.ac.kr', 'wrong9999');
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'invalid_login');
  }
  const fifth = await pwLogin(ctx, 'me@kangnam.ac.kr', 'wrong9999');
  assert.equal(fifth.status, 429);
  assert.equal(fifth.body.error.code, 'login_locked');
  assert.equal((await pwLogin(ctx, 'me@kangnam.ac.kr', PW)).status, 429, 'right password is refused while locked');
  ctx.advance(15 * 60_000 + 1);
  assert.equal((await pwLogin(ctx, 'me@kangnam.ac.kr', PW)).status, 200, 'unlocked afterwards');
  assert.equal((await pwLogin(ctx, 'me@kangnam.ac.kr', 'wrong9999')).status, 401, 'counter restarted');
});

test('sign-up needs a password with letters and numbers (8–100)', async () => {
  const ctx = setup();
  await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'a@kangnam.ac.kr' } });
  const code = ctx.mailer.sent[0].code;
  for (const [pw, reason] of [['short1', 'short'], ['abcdefgh', 'weak'], ['12345678', 'weak'], ['a1'.repeat(51), 'long'], [undefined, 'short']]) {
    const r = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code, password: pw } });
    assert.equal(r.status, 400, String(pw));
    assert.equal(r.body.error.code, 'weak_password');
    assert.equal(r.body.error.reason, reason);
  }
  const ok = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'a@kangnam.ac.kr', code, password: 'good pass 1' } });
  assert.equal(ok.status, 200, 'a weak password does not use up the code');
});

test('password reset: only for existing accounts, new password works, old one and old sessions stop', async () => {
  const ctx = setup();
  const nobody = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'new@kangnam.ac.kr', purpose: 'reset' } });
  assert.equal(nobody.status, 404);
  assert.equal(nobody.body.error.code, 'not_registered');

  const oldCookie = await login(ctx, 'me@kangnam.ac.kr');
  const r = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'me@kangnam.ac.kr', purpose: 'reset', lang: 'en' } });
  assert.equal(r.status, 200);
  assert.equal(ctx.mailer.sent.at(-1).purpose, 'reset');
  const v = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'me@kangnam.ac.kr', code: ctx.mailer.sent.at(-1).code, password: 'newpass99' } });
  assert.equal(v.status, 200);
  assert.deepEqual((await call(ctx.h.me, 'GET', '/api/me', { cookie: oldCookie })).body, { user: null }, 'other devices logged out');
  assert.deepEqual((await call(ctx.h.me, 'GET', '/api/me', { cookie: v.cookie.split(';')[0] })).body, { user: { role: 'student' } });
  assert.equal((await pwLogin(ctx, 'me@kangnam.ac.kr', PW)).status, 401);
  assert.equal((await pwLogin(ctx, 'me@kangnam.ac.kr', 'newpass99')).status, 200);
});

test('a role set before sign-up (npm run qna:role) is kept when the person signs up', async () => {
  const ctx = setup();
  const { emailHash } = await import('../lib/auth.js');
  await ctx.store.setRole(emailHash(SECRET, 'staff9@kangnam.ac.kr'), 'staff');
  const pre = await call(ctx.h.authCode, 'POST', '/api/auth-code', { body: { email: 'staff9@kangnam.ac.kr' } });
  assert.equal(pre.status, 200, 'pre-set account without password can still sign up');
  const v = await call(ctx.h.authVerify, 'POST', '/api/auth-verify', { body: { email: 'staff9@kangnam.ac.kr', code: ctx.mailer.sent[0].code, password: PW } });
  assert.deepEqual(v.body, { user: { role: 'staff' } });
  assert.equal((await pwLogin(ctx, 'staff9@kangnam.ac.kr', PW)).body.user.role, 'staff');
});

// ---------- browsing (US1) ----------

async function seeded() {
  const ctx = setup({ store: createMemoryStore({ roleFor: () => 'student' }) });
  const alice = await login(ctx, 'alice@kangnam.ac.kr');
  const bob = await login(ctx, 'bob@kangnam.ac.kr');
  await ctx.store.setRole(ctx.store.db.users[0].email_hash, 'student');
  const post = (cookie, over) => call(ctx.h.questions, 'POST', '/api/questions', { cookie, body: question(over) });
  const pub1 = (await post(alice, { title: '세탁실 시간', body: '세탁 몇 시까지?' })).body.question;
  const priv = (await post(alice, { title: '건강보험 고지서', body: '비밀 세탁 질문', category: '건강', isPublic: false })).body.question;
  const pub2 = (await post(bob, { title: '수강신청 언제', body: '장바구니?', category: '학업' })).body.question;
  return { ctx, alice, bob, pub1, priv, pub2 };
}

test('public list: newest first, no private questions, category filter, search (SC-002)', async () => {
  const { ctx, pub1, priv, pub2 } = await seeded();
  const all = await call(ctx.h.questions, 'GET', '/api/questions');
  assert.equal(all.status, 200);
  assert.deepEqual(all.body.items.map((q) => q.id), [pub2.id, pub1.id]);
  assert.equal(all.body.next, null);
  assert.ok(!all.text.includes(priv.title));
  assert.deepEqual(all.body.items[0], { id: pub2.id, title: '수강신청 언제', category: '학업', status: 'waiting', isPublic: true, createdAt: all.body.items[0].createdAt, answerCount: 0, author: 'student', mine: false });

  const housing = await call(ctx.h.questions, 'GET', '/api/questions?cat=' + encodeURIComponent('주거'));
  assert.deepEqual(housing.body.items.map((q) => q.id), [pub1.id]);
  const search = await call(ctx.h.questions, 'GET', '/api/questions?q=' + encodeURIComponent('세탁'));
  assert.deepEqual(search.body.items.map((q) => q.id), [pub1.id], 'private question with the same word stays hidden');
  const wild = await call(ctx.h.questions, 'GET', '/api/questions?q=%25');
  assert.deepEqual(wild.body.items, [], '% is searched literally');
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?cat=nope')).status, 400);
});

test('public list pages by 20 with a cursor', async () => {
  const ctx = setup();
  const cookie = await login(ctx, 'many@kangnam.ac.kr');
  for (let i = 0; i < 25; i++) {
    const day = Math.floor(i / 10); // stay under 10 questions per day
    if (i && i % 10 === 0) ctx.advance(24 * 3600_000);
    void day;
    await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body: question({ title: 'q' + i }) });
  }
  const p1 = await call(ctx.h.questions, 'GET', '/api/questions');
  assert.equal(p1.body.items.length, 20);
  assert.ok(p1.body.next);
  const p2 = await call(ctx.h.questions, 'GET', '/api/questions?before=' + p1.body.next);
  assert.equal(p2.body.items.length, 5);
  assert.equal(p2.body.next, null);
  assert.equal(new Set([...p1.body.items, ...p2.body.items].map((q) => q.id)).size, 25);
});

test('detail: public for everyone, private only for the author (404 for others)', async () => {
  const { ctx, alice, bob, pub1, priv } = await seeded();
  const d = await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id);
  assert.equal(d.status, 200);
  assert.equal(d.body.question.body, '세탁 몇 시까지?');
  assert.equal(d.body.question.author, 'student');
  assert.deepEqual(d.body.answers, []);
  assert.deepEqual(d.body.can, { answer: false, manage: false });
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=' + priv.id)).status, 404);
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=' + priv.id, { cookie: bob })).status, 404);
  const own = await call(ctx.h.questions, 'GET', '/api/questions?id=' + priv.id, { cookie: alice });
  assert.equal(own.status, 200);
  assert.deepEqual(own.body.can, { answer: false, manage: true });
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=99999')).status, 404);
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=abc')).status, 404);
});

// ---------- asking (US2) ----------

test('asking: login required, duplicate request id saves once, 10 per day', async () => {
  const ctx = setup();
  assert.equal((await call(ctx.h.questions, 'POST', '/api/questions', { body: question() })).status, 401);
  const cookie = await login(ctx, 's1@kangnam.ac.kr');
  const body = question();
  const first = await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body });
  assert.equal(first.status, 201);
  assert.equal(first.body.question.status, 'waiting');
  assert.equal(first.body.question.mine, true);
  const again = await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body });
  assert.equal(again.status, 200);
  assert.equal(again.body.question.id, first.body.question.id);
  assert.equal(ctx.store.db.questions.length, 1);
  for (let i = 0; i < 9; i++) assert.equal((await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body: question() })).status, 201);
  const over = await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body: question() });
  assert.equal(over.status, 429);
  assert.equal(over.body.error.code, 'question_limit');
  assert.ok(over.body.error.resetsAt);
  const bad = await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body: question({ title: 'x'.repeat(101) }) });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.field, 'title');
  const badCat = await call(ctx.h.questions, 'POST', '/api/questions', { cookie, body: question({ category: '없음' }) });
  assert.equal(badCat.body.error.field, 'category');
});

test('my questions include private ones; scope=mine needs login', async () => {
  const { ctx, alice, pub1, priv } = await seeded();
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?scope=mine')).status, 401);
  const mine = await call(ctx.h.questions, 'GET', '/api/questions?scope=mine', { cookie: alice });
  assert.deepEqual(mine.body.items.map((q) => q.id), [priv.id, pub1.id]);
  assert.ok(mine.body.items.every((q) => q.mine));
});

// ---------- answering (US3) ----------

async function withAnswerers() {
  const s = await seeded();
  const store = s.ctx.store;
  const staff = await login(s.ctx, 'staff1@kangnam.ac.kr');
  const helper = await login(s.ctx, 'helper1@kangnam.ac.kr');
  await store.setRole(store.db.users[2].email_hash, 'staff');
  await store.setRole(store.db.users[3].email_hash, 'helper');
  return { ...s, staff, helper };
}

test('only staff and helpers can answer (SC-003); answers show the role and update the status', async () => {
  const { ctx, alice, bob, staff, helper, pub1, priv } = await withAnswerers();
  const ans = (cookie, over = {}) => call(ctx.h.answers, 'POST', '/api/answers', { cookie, body: { requestId: randomUUID(), questionId: pub1.id, body: '밤 10시까지예요.', ...over } });
  assert.equal((await ans(undefined)).status, 401);
  assert.equal((await ans(bob)).status, 403);
  assert.equal((await ans(alice)).status, 403, 'the asker is a student too');
  assert.equal(ctx.store.db.answers.length, 0);

  const rid = randomUUID();
  const a1 = await ans(staff, { requestId: rid });
  assert.equal(a1.status, 201);
  assert.equal(a1.body.answer.authorRole, 'staff');
  assert.equal((await ans(staff, { requestId: rid })).status, 200, 'retry returns the same answer');
  assert.equal(ctx.store.db.answers.length, 1);
  assert.equal((await ans(helper, { questionId: priv.id })).status, 201, 'answerers can answer private questions');
  assert.equal((await ans(helper, { questionId: 99999 })).status, 404);

  const d = await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id);
  assert.equal(d.body.question.status, 'answered');
  assert.equal(d.body.answers[0].authorRole, 'staff');
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id, { cookie: helper })).body.can.answer, true);
});

test('waiting list is for answerers and includes private questions', async () => {
  const { ctx, bob, staff, priv, pub1, pub2 } = await withAnswerers();
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?scope=waiting', { cookie: bob })).status, 403);
  const w = await call(ctx.h.questions, 'GET', '/api/questions?scope=waiting', { cookie: staff });
  assert.deepEqual(w.body.items.map((q) => q.id), [pub2.id, priv.id, pub1.id]);
  await call(ctx.h.answers, 'POST', '/api/answers', { cookie: staff, body: { requestId: randomUUID(), questionId: pub1.id, body: '답' } });
  const w2 = await call(ctx.h.questions, 'GET', '/api/questions?scope=waiting', { cookie: staff });
  assert.deepEqual(w2.body.items.map((q) => q.id), [pub2.id, priv.id]);
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=' + priv.id, { cookie: staff })).status, 200);
});

test('answer edits: own answer only, marked edited, not after losing the role', async () => {
  const { ctx, staff, helper, pub1 } = await withAnswerers();
  const a = (await call(ctx.h.answers, 'POST', '/api/answers', { cookie: helper, body: { requestId: randomUUID(), questionId: pub1.id, body: '처음' } })).body.answer;
  assert.equal((await call(ctx.h.answers, 'PATCH', '/api/answers?id=' + a.id, { cookie: staff, body: { body: '남의 것' } })).status, 403);
  const ed = await call(ctx.h.answers, 'PATCH', '/api/answers?id=' + a.id, { cookie: helper, body: { body: '고침' } });
  assert.equal(ed.status, 200);
  assert.equal(ed.body.answer.body, '고침');
  assert.equal(ed.body.answer.edited, true);
  await ctx.store.setRole(ctx.store.db.users[3].email_hash, 'student');
  assert.equal((await call(ctx.h.answers, 'PATCH', '/api/answers?id=' + a.id, { cookie: helper, body: { body: '다시' } })).status, 403);
  const d = await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id);
  assert.equal(d.body.answers[0].authorRole, 'helper', 'old answers keep their label');
});

// ---------- managing, helpful, withdrawal (US4) ----------

test('only the author marks solved, changes visibility or deletes', async () => {
  const { ctx, alice, bob, staff, pub1 } = await withAnswerers();
  const patch = (cookie, body) => call(ctx.h.questions, 'PATCH', '/api/questions?id=' + pub1.id, { cookie, body });
  assert.equal((await patch(undefined, { solved: true })).status, 401);
  assert.equal((await patch(bob, { solved: true })).status, 403);
  assert.equal((await patch(staff, { solved: true })).status, 403);
  const s = await patch(alice, { solved: true });
  assert.equal(s.body.question.status, 'solved');
  await patch(alice, { isPublic: false });
  const list = await call(ctx.h.questions, 'GET', '/api/questions');
  assert.ok(!list.body.items.some((q) => q.id === pub1.id), 'private now → gone from the public list');
  assert.equal((await patch(alice, { solved: 'x' })).status, 400);
  assert.equal((await call(ctx.h.questions, 'DELETE', '/api/questions?id=' + pub1.id, { cookie: bob })).status, 404, 'bob cannot even see it now');
  assert.equal((await call(ctx.h.questions, 'DELETE', '/api/questions?id=' + pub1.id, { cookie: alice })).status, 200);
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id, { cookie: alice })).status, 404);
});

test('helpful: once per person, can be undone, login required', async () => {
  const { ctx, alice, bob, staff, pub1, priv } = await withAnswerers();
  const a = (await call(ctx.h.answers, 'POST', '/api/answers', { cookie: staff, body: { requestId: randomUUID(), questionId: pub1.id, body: '답' } })).body.answer;
  const pa = (await call(ctx.h.answers, 'POST', '/api/answers', { cookie: staff, body: { requestId: randomUUID(), questionId: priv.id, body: '비공개 답' } })).body.answer;
  const put = (cookie, id = a.id) => call(ctx.h.helpful, 'PUT', '/api/helpful?answerId=' + id, { cookie });
  assert.equal((await put(undefined)).status, 401);
  assert.deepEqual((await put(bob)).body, { helpfulCount: 1, helpedByMe: true });
  assert.deepEqual((await put(bob)).body, { helpfulCount: 1, helpedByMe: true });
  assert.deepEqual((await put(alice)).body, { helpfulCount: 2, helpedByMe: true });
  assert.deepEqual((await call(ctx.h.helpful, 'DELETE', '/api/helpful?answerId=' + a.id, { cookie: bob })).body, { helpfulCount: 1, helpedByMe: false });
  assert.equal((await put(bob, pa.id)).status, 404, 'cannot react to an answer on a private question you cannot see');
  const d = await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id, { cookie: alice });
  assert.equal(d.body.answers[0].helpfulCount, 1);
  assert.equal(d.body.answers[0].helpedByMe, true);
});

test('withdrawal: private questions deleted, public ones stay anonymous, same email = new account (FR-005b)', async () => {
  const { ctx, alice, bob, staff, pub1, priv } = await withAnswerers();
  const a = (await call(ctx.h.answers, 'POST', '/api/answers', { cookie: staff, body: { requestId: randomUUID(), questionId: pub1.id, body: '답' } })).body.answer;
  await call(ctx.h.helpful, 'PUT', '/api/helpful?answerId=' + a.id, { cookie: alice });
  await call(ctx.h.helpful, 'PUT', '/api/helpful?answerId=' + a.id, { cookie: bob });

  assert.equal((await call(ctx.h.me, 'DELETE', '/api/me', { cookie: alice, body: {} })).status, 400, 'needs confirm');
  const out = await call(ctx.h.me, 'DELETE', '/api/me', { cookie: alice, body: { confirm: true } });
  assert.equal(out.status, 200);
  assert.match(out.cookie, /Max-Age=0/);
  assert.deepEqual((await call(ctx.h.me, 'GET', '/api/me', { cookie: alice })).body, { user: null });
  assert.equal((await call(ctx.h.questions, 'GET', '/api/questions?id=' + priv.id, { cookie: staff })).status, 404, 'private question is gone');
  const pub = await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id, { cookie: staff });
  assert.equal(pub.status, 200, 'public question stays');
  assert.equal(pub.body.answers[0].helpfulCount, 1, "alice's reaction is removed");

  const again = await login(ctx, 'alice@kangnam.ac.kr');
  const mine = await call(ctx.h.questions, 'GET', '/api/questions?scope=mine', { cookie: again });
  assert.deepEqual(mine.body.items, [], 'old questions are not linked to the new account');
  const d = await call(ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id, { cookie: again });
  assert.equal(d.body.question.mine, false);
  assert.equal(d.body.can.manage, false);
});

// ---------- privacy invariant (SC-004) ----------

test('no response ever contains emails, hashes or internal user ids', async () => {
  const { ctx, alice, staff, pub1, priv } = await withAnswerers();
  await call(ctx.h.answers, 'POST', '/api/answers', { cookie: staff, body: { requestId: randomUUID(), questionId: pub1.id, body: '답' } });
  const texts = [];
  for (const [fn, m, p, cookie] of [
    [ctx.h.questions, 'GET', '/api/questions', undefined],
    [ctx.h.questions, 'GET', '/api/questions?scope=mine', alice],
    [ctx.h.questions, 'GET', '/api/questions?scope=waiting', staff],
    [ctx.h.questions, 'GET', '/api/questions?id=' + pub1.id, alice],
    [ctx.h.questions, 'GET', '/api/questions?id=' + priv.id, staff],
    [ctx.h.me, 'GET', '/api/me', staff],
  ]) texts.push((await call(fn, m, p, { cookie })).text);
  const all = texts.join('\n');
  for (const needle of ['@kangnam', 'email', 'author_id', 'authorId', 'user_id', 'userId', ...ctx.store.db.users.map((u) => u.email_hash)]) {
    assert.ok(!all.includes(needle), needle);
  }
});

test('wrong methods are 405', async () => {
  const ctx = setup();
  assert.equal((await call(ctx.h.authCode, 'GET', '/api/auth-code')).status, 405);
  assert.equal((await call(ctx.h.answers, 'GET', '/api/answers')).status, 405);
  assert.equal((await call(ctx.h.helpful, 'POST', '/api/helpful?answerId=1')).status, 405);
});
