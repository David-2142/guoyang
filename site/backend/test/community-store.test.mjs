// The real SQL store (community-store.js) against a LOCAL PostgreSQL, through the same handlers.
// Runs only with COMMUNITY_DB_TEST=1 and a localhost DATABASE_URL (after `npm run db:setup`):
//   $env:COMMUNITY_DB_TEST='1'; node --test backend/test/community-store.test.mjs
// Everything it creates is deleted at the end. specs/004-qna-community T039

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createCommunityHandlers } from '../lib/community-handlers.js';
import { createPgStore } from '../lib/community-store.js';
import { getSql, isLocalUrl } from '../lib/db.js';
import { loadDotEnv } from '../lib/env.js';
import { createFakeMailer } from './fakes.mjs';

if (process.env.COMMUNITY_DB_TEST === '1') loadDotEnv();
const url = process.env.DATABASE_URL;
const enabled = process.env.COMMUNITY_DB_TEST === '1' && url && isLocalUrl(url);

test('community store on local PostgreSQL: login, ask, answer, helpful, privacy, withdrawal', { skip: !enabled && 'set COMMUNITY_DB_TEST=1 with a local DATABASE_URL' }, async () => {
  const sql = getSql(process.env);
  const store = createPgStore(sql);
  const mailer = createFakeMailer();
  const secret = randomBytes(24).toString('hex'); // fresh accounts every run
  let clock = new Date();
  const h = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env: { AUTH_SECRET: secret }, now: () => new Date(clock) });
  const tag = randomBytes(4).toString('hex');
  const call = async (fn, method, path, { body, cookie } = {}) => {
    const res = await fn(new Request('https://t.test' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) }));
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text, cookie: res.headers.get('set-cookie') };
  };
  const login = async (local) => {
    const email = `${local}-${tag}@kangnam.ac.kr`;
    assert.equal((await call(h.authCode, 'POST', '/api/auth-code', { body: { email } })).status, 200);
    const password = 'pass1234';
    const wrong = await call(h.authVerify, 'POST', '/api/auth-verify', { body: { email, password, code: mailer.sent.at(-1).code === '000000' ? '111111' : '000000' } });
    assert.equal(wrong.body.error.attemptsLeft, 4);
    const v = await call(h.authVerify, 'POST', '/api/auth-verify', { body: { email, password, code: mailer.sent.at(-1).code } });
    assert.equal(v.status, 200, v.text);
    assert.equal((await call(h.authCode, 'POST', '/api/auth-code', { body: { email } })).status, 409, 'signed up once');
    assert.equal((await call(h.login, 'POST', '/api/login', { body: { email, password: 'wrong1234' } })).status, 401);
    const l = await call(h.login, 'POST', '/api/login', { body: { email, password } });
    assert.equal(l.status, 200, l.text);
    return { cookie: l.cookie.split(';')[0], email };
  };
  const created = [];
  try {
    const alice = await login('alice');
    const staff = await login('staff');
    const [{ id: staffId }] = await sql.query('SELECT id FROM users WHERE email_hash = $1', [(await import('../lib/auth.js')).emailHash(secret, staff.email)]);
    await sql.query("UPDATE users SET role = 'staff' WHERE id = $1", [staffId]);

    const ask = (body) => call(h.questions, 'POST', '/api/questions', { cookie: alice.cookie, body });
    const qb = { requestId: randomUUID(), title: `세탁실 ${tag}`, body: '50% 할인_테스트', category: '주거', isPublic: true };
    const q1 = await ask(qb);
    assert.equal(q1.status, 201, q1.text);
    created.push(q1.body.question.id);
    assert.equal((await ask(qb)).status, 200, 'same requestId → existing question');
    const q2 = await ask({ ...qb, requestId: randomUUID(), title: `비공개 ${tag}`, isPublic: false });
    created.push(q2.body.question.id);

    const pub = await call(h.questions, 'GET', '/api/questions?q=' + encodeURIComponent(tag));
    assert.deepEqual(pub.body.items.map((q) => q.id), [q1.body.question.id]);
    const pct = await call(h.questions, 'GET', '/api/questions?q=' + encodeURIComponent('50%'));
    assert.ok(pct.body.items.some((q) => q.id === q1.body.question.id), 'literal % matches');
    const mine = await call(h.questions, 'GET', '/api/questions?scope=mine', { cookie: alice.cookie });
    assert.deepEqual(mine.body.items.map((q) => q.id), [q2.body.question.id, q1.body.question.id]);
    const page = await call(h.questions, 'GET', '/api/questions?scope=mine&before=' + q2.body.question.id, { cookie: alice.cookie });
    assert.deepEqual(page.body.items.map((q) => q.id), [q1.body.question.id], 'cursor');

    const ans = await call(h.answers, 'POST', '/api/answers', { cookie: staff.cookie, body: { requestId: randomUUID(), questionId: q1.body.question.id, body: '밤 10시까지' } });
    assert.equal(ans.status, 201, ans.text);
    assert.equal((await call(h.answers, 'POST', '/api/answers', { cookie: alice.cookie, body: { requestId: randomUUID(), questionId: q1.body.question.id, body: 'x' } })).status, 403);
    const ed = await call(h.answers, 'PATCH', '/api/answers?id=' + ans.body.answer.id, { cookie: staff.cookie, body: { body: '밤 11시까지' } });
    assert.equal(ed.body.answer.edited, true);
    assert.deepEqual((await call(h.helpful, 'PUT', '/api/helpful?answerId=' + ans.body.answer.id, { cookie: alice.cookie })).body, { helpfulCount: 1, helpedByMe: true });
    assert.deepEqual((await call(h.helpful, 'PUT', '/api/helpful?answerId=' + ans.body.answer.id, { cookie: alice.cookie })).body, { helpfulCount: 1, helpedByMe: true });

    const d = await call(h.questions, 'GET', '/api/questions?id=' + q1.body.question.id, { cookie: alice.cookie });
    assert.equal(d.body.question.status, 'answered');
    assert.equal(d.body.answers[0].helpedByMe, true);
    assert.ok(!d.text.includes(alice.email) && !d.text.includes('author_id'));
    const solved = await call(h.questions, 'PATCH', '/api/questions?id=' + q1.body.question.id, { cookie: alice.cookie, body: { solved: true } });
    assert.equal(solved.body.question.status, 'solved');
    const waiting = await call(h.questions, 'GET', '/api/questions?scope=waiting', { cookie: staff.cookie });
    assert.ok(waiting.body.items.some((q) => q.id === q2.body.question.id), 'private question waits for staff');

    clock = new Date(clock.getTime() + 1000);
    assert.equal((await call(h.me, 'DELETE', '/api/me', { cookie: alice.cookie, body: { confirm: true } })).status, 200);
    assert.equal((await call(h.questions, 'GET', '/api/questions?id=' + q2.body.question.id, { cookie: staff.cookie })).status, 404, 'private question deleted');
    const kept = await call(h.questions, 'GET', '/api/questions?id=' + q1.body.question.id, { cookie: staff.cookie });
    assert.equal(kept.status, 200, 'public question kept');
    assert.equal(kept.body.answers[0].helpfulCount, 0, 'helpful removed with the account');
    assert.deepEqual((await call(h.me, 'GET', '/api/me', { cookie: alice.cookie })).body, { user: null });
  } finally {
    const { emailHash } = await import('../lib/auth.js');
    const hashes = ['alice', 'staff'].map((l) => emailHash(secret, `${l}-${tag}@kangnam.ac.kr`));
    for (const id of created) await sql.query('DELETE FROM questions WHERE id = $1', [id]);
    await sql.query('DELETE FROM users WHERE email_hash = ANY($1)', [hashes]);      // sessions, answers' author → cascade / SET NULL
    await sql.query('DELETE FROM auth_codes WHERE email_hash = ANY($1)', [hashes]);
    await sql.end();
  }
});
