// The real 관리자 SQL (admin-store.js via createPgStore) against a LOCAL PostgreSQL, through the handlers.
// Runs only with COMMUNITY_DB_TEST=1 and a localhost DATABASE_URL (after `npm run db:setup`):
//   $env:COMMUNITY_DB_TEST='1'; node --test backend/test/admin-store.test.mjs
// Everything it creates is deleted at the end. specs/007-admin

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createAdminHandlers } from '../lib/admin-handlers.js';
import { loadAppContent } from '../lib/app-content.js';
import { createBoardHandlers } from '../lib/board-handlers.js';
import { createCommunityHandlers } from '../lib/community-handlers.js';
import { createPgStore } from '../lib/community-store.js';
import { emailHash } from '../lib/auth.js';
import { getSql, isLocalUrl } from '../lib/db.js';
import { loadDotEnv } from '../lib/env.js';
import { createFakeMailer } from './fakes.mjs';

if (process.env.COMMUNITY_DB_TEST === '1') loadDotEnv();
const url = process.env.DATABASE_URL;
const enabled = process.env.COMMUNITY_DB_TEST === '1' && url && isLocalUrl(url);

test('admin store on local PostgreSQL: applications, roles, summary, reports queue', { skip: !enabled && 'set COMMUNITY_DB_TEST=1 with a local DATABASE_URL' }, async () => {
  const sql = getSql(process.env);
  const store = createPgStore(sql);
  const mailer = createFakeMailer();
  const secret = randomBytes(24).toString('hex');
  let clock = new Date();
  const now = () => new Date(clock);
  const env = { AUTH_SECRET: secret };
  const account = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env, now });
  const { board } = createBoardHandlers({ getStore: () => store, now });
  const { admin, helperApply } = createAdminHandlers({ getStore: () => store, env, now });
  const tag = randomBytes(4).toString('hex');
  const call = async (fn, method, path, { body, cookie } = {}) => {
    const res = await fn(new Request('https://t.test' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) }));
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  };
  const userIds = [];
  const login = async (local, role = 'student') => {
    const email = `${local}-${tag}@kangnam.ac.kr`;
    assert.equal((await call(account.authCode, 'POST', '/api/auth-code', { body: { email } })).status, 200);
    const res = await account.authVerify(new Request('https://t.test/api/auth-verify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'pass1234', code: mailer.sent.at(-1).code }),
    }));
    assert.equal(res.status, 200);
    const [{ id }] = await sql.query('SELECT id FROM users WHERE email_hash = $1', [emailHash(secret, email)]);
    userIds.push(Number(id));
    if (role !== 'student') await sql.query('UPDATE users SET role = $2 WHERE id = $1', [id, role]);
    return { cookie: res.headers.get('set-cookie').split(';')[0], id: Number(id), email };
  };
  const postIds = [];
  const guideIds = [];
  try {
    const staff = await login('staff', 'admin'); // admin: may also give the staff role
    const a = await login('a');
    const b = await login('b');
    const before = (await call(admin, 'GET', '/api/admin?op=summary', { cookie: staff.cookie })).body.counts;

    // applications
    const ap = { languages: 'ko, en', intro: `소개 ${tag}` };
    assert.equal((await call(helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: ap })).status, 201);
    assert.equal((await call(helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: ap })).body.already, true, 'partial unique index');
    assert.equal((await call(helperApply, 'POST', '/api/helper-apply', { cookie: b.cookie, body: ap })).status, 201);
    assert.equal((await call(helperApply, 'DELETE', '/api/helper-apply', { cookie: b.cookie })).status, 200);
    assert.equal((await call(helperApply, 'GET', '/api/helper-apply', { cookie: b.cookie })).body.application, null);
    assert.equal((await call(helperApply, 'POST', '/api/helper-apply', { cookie: b.cookie, body: ap })).status, 201);
    const s1 = (await call(admin, 'GET', '/api/admin?op=summary', { cookie: staff.cookie })).body.counts;
    assert.equal(s1.pendingApplications, before.pendingApplications + 2);

    const pending = (await call(admin, 'GET', '/api/admin?op=applications', { cookie: staff.cookie })).body.items.filter((x) => userIds.includes(x.userId));
    assert.deepEqual(pending.map((x) => [x.userId, x.role, x.status, x.answerCount]), [[a.id, 'student', 'pending', 0], [b.id, 'student', 'pending', 0]]);
    const [appA, appB] = pending;
    assert.deepEqual((await call(admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appA.id, approve: true } })).body.user, { id: a.id, role: 'helper' });
    assert.equal((await call(admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appA.id, approve: true } })).status, 409);
    assert.deepEqual((await call(admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appB.id, approve: false } })).body.user, { id: b.id, role: 'student' });
    assert.equal((await call(account.me, 'GET', '/api/me', { cookie: a.cookie })).body.user.role, 'helper');
    const decided = (await call(admin, 'GET', '/api/admin?op=applications&status=decided', { cookie: staff.cookie })).body.items.filter((x) => userIds.includes(x.userId));
    assert.deepEqual(decided.map((x) => x.status).sort(), ['approved', 'rejected']);
    assert.ok(decided.every((x) => x.decidedAt));

    // roles
    const members = (await call(admin, 'GET', '/api/admin?op=members', { cookie: staff.cookie })).body.items.filter((m) => userIds.includes(m.id));
    assert.deepEqual(members.map((m) => [m.id, m.role, m.me]), [[staff.id, 'admin', true], [a.id, 'helper', false]]);
    assert.deepEqual((await call(admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { email: b.email, role: 'staff' } })).body.user, { id: b.id, role: 'staff' });
    assert.deepEqual((await call(admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: b.id, role: 'student' } })).body.user, { id: b.id, role: 'student' });
    assert.equal((await call(admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: staff.id, role: 'student' } })).body.error.code, 'own_role');

    // reports queue
    const p = (await call(board, 'POST', '/api/board', { cookie: b.cookie, body: { requestId: randomUUID(), category: 'etc', title: `광고 ${tag}`, body: '링크' } })).body.post;
    postIds.push(p.id);
    const c = (await call(board, 'POST', '/api/board?action=comment', { cookie: b.cookie, body: { requestId: randomUUID(), postId: p.id, body: `댓글 ${tag}` } })).body.comment;
    assert.equal((await call(board, 'POST', '/api/board?action=report', { cookie: a.cookie, body: { postId: p.id, reason: 'spam' } })).status, 201);
    assert.equal((await call(board, 'POST', '/api/board?action=report', { cookie: staff.cookie, body: { postId: p.id, reason: 'other' } })).status, 201);
    assert.equal((await call(board, 'POST', '/api/board?action=report', { cookie: a.cookie, body: { commentId: c.id, reason: 'abuse' } })).status, 201);
    const mine = async () => (await call(admin, 'GET', '/api/admin?op=reports', { cookie: staff.cookie })).body.items.filter((x) => x.postId === p.id);
    let q = await mine();
    assert.deepEqual(q.map((x) => [x.kind, x.id, x.hidden, x.reportCount, x.postTitle]), [['post', p.id, false, 2, `광고 ${tag}`], ['comment', c.id, false, 1, `광고 ${tag}`]]);
    assert.deepEqual(q[0].reasons, { spam: 1, other: 1 });
    const s2 = (await call(admin, 'GET', '/api/admin?op=summary', { cookie: staff.cookie })).body.counts;
    assert.equal(s2.flaggedPosts, before.flaggedPosts + 1);
    assert.equal(s2.flaggedComments, before.flaggedComments + 1);

    assert.equal((await call(admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'post', id: p.id, action: 'hide' } })).status, 200);
    assert.equal((await call(admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'comment', id: c.id, action: 'restore' } })).status, 200);
    q = await mine();
    assert.deepEqual(q.map((x) => [x.kind, x.hidden, x.hiddenBy]), [['post', true, 'staff']]);
    assert.equal((await call(board, 'GET', '/api/board?id=' + p.id)).status, 404, 'hidden from the public');
    assert.equal((await call(admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'comment', id: c.id, action: 'delete' } })).status, 200);
    assert.equal((await call(admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'post', id: p.id, action: 'delete' } })).status, 200);
    assert.deepEqual(await mine(), []);
    postIds.length = 0;

    // guides: edit a seed guide, add one, delete it; the content query merges them
    const gl = (await call(admin, 'GET', '/api/admin?op=guides', { cookie: staff.cookie })).body;
    const seedGuide = gl.items.find((g) => g.status === 'seed');
    const nb = {
      category: gl.categories[0], title_ko: `추가 ${tag}`, title_en: `Added ${tag}`, action_ko: '내용', action_en: 'Body',
      scope: 'south_korea', reviewed_on: '2026-12-11', source_ids: [gl.sources[0].id], steps_ko: ['하나'], steps_en: ['one'],
    };
    const add = await call(admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { guide: nb } });
    assert.equal(add.status, 200, add.text);
    guideIds.push(add.body.id, seedGuide.id);
    assert.equal((await call(admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { id: seedGuide.id, guide: { ...seedGuide, title_ko: `바뀜 ${tag}` } } })).status, 200);
    let shown = (await loadAppContent(sql)).guides;
    assert.equal(shown.find((g) => g.id === seedGuide.id).title_ko, `바뀜 ${tag}`);
    assert.deepEqual(shown.find((g) => g.id === add.body.id).steps_ko, ['하나'], 'jsonb round trip');
    assert.equal((await call(admin, 'POST', '/api/admin?op=guide-delete', { cookie: staff.cookie, body: { id: seedGuide.id } })).status, 200);
    shown = (await loadAppContent(sql)).guides;
    assert.equal(shown.some((g) => g.id === seedGuide.id), false);
    assert.equal((await call(admin, 'POST', '/api/admin?op=guide-revert', { cookie: staff.cookie, body: { id: seedGuide.id } })).status, 200);
    assert.equal((await call(admin, 'POST', '/api/admin?op=guide-delete', { cookie: staff.cookie, body: { id: add.body.id } })).status, 200);
    shown = (await loadAppContent(sql)).guides;
    assert.equal(shown.find((g) => g.id === seedGuide.id).title_ko, seedGuide.title_ko);
    assert.equal(shown.some((g) => g.id === add.body.id), false);

    // withdrawal cascades to applications
    assert.equal((await call(account.me, 'DELETE', '/api/me', { cookie: b.cookie, body: { confirm: true } })).status, 200);
    const [{ n }] = await sql.query('SELECT count(*)::int AS n FROM helper_applications WHERE user_id = $1', [b.id]);
    assert.equal(n, 0);
  } finally {
    if (postIds.length) await sql.query('DELETE FROM board_posts WHERE id = ANY($1::bigint[])', [postIds]);
    if (guideIds.length) await sql.query('DELETE FROM guide_edits WHERE id = ANY($1::text[])', [guideIds]);
    if (userIds.length) {
      await sql.query('DELETE FROM usage WHERE scope = ANY($1::text[])', [userIds.map((i) => 'user:' + i)]);
      await sql.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [userIds]);
    }
    await sql.end?.();
  }
});
