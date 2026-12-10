// 관리자 handlers (/api/admin, /api/helper-apply) against the in-memory store; login through the real
// account handlers so the session cookie is the one the site uses. specs/007-admin
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createAdminHandlers, queueItemView, validateApplication, validateModeration, validateRoleChange } from '../lib/admin-handlers.js';
import { createBoardHandlers } from '../lib/board-handlers.js';
import { createCommunityHandlers } from '../lib/community-handlers.js';
import { createFakeMailer, createMemoryStore } from './fakes.mjs';

const BASE = 'https://app.test';
const SECRET = 's'.repeat(40);

function setup({ noStore = false } = {}) {
  let clock = new Date('2026-12-10T03:00:00Z');
  const now = () => new Date(clock);
  const store = createMemoryStore();
  const mailer = createFakeMailer();
  const env = { AUTH_SECRET: SECRET };
  const account = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env, now });
  const { board } = createBoardHandlers({ getStore: () => store, now });
  const { admin, helperApply } = createAdminHandlers({ getStore: () => (noStore ? null : store), env, now });
  const advance = (ms) => { clock = new Date(clock.getTime() + ms); };
  return { admin, helperApply, board, account, store, mailer, advance };
}

async function call(fn, method, path, { body, cookie, origin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  const res = await fn(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}

async function login(ctx, email, role = 'student') {
  assert.equal((await call(ctx.account.authCode, 'POST', '/api/auth-code', { body: { email } })).status, 200);
  const code = ctx.mailer.sent.at(-1).code;
  const v = await ctx.account.authVerify(new Request(BASE + '/api/auth-verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code, password: 'pass1234' }),
  }));
  assert.equal(v.status, 200);
  ctx.advance(61_000);
  const user = ctx.store.db.users.at(-1);
  user.role = role;
  return { cookie: v.headers.get('set-cookie').split(';')[0], id: user.id, email };
}

const apply = { languages: '한국어, English, 中文', intro: '3학년 경영학과, 1년 동안 유학생 멘토를 했어요.' };

test('validation', () => {
  assert.deepEqual(validateApplication({ languages: '  ko ', intro: ' hi ' }), { ok: true, value: { languages: 'ko', intro: 'hi' } });
  assert.equal(validateApplication({ languages: ' ', intro: 'x' }).field, 'languages');
  assert.equal(validateApplication({ languages: 'ko', intro: 'x'.repeat(501) }).field, 'intro');
  assert.equal(validateApplication(null).field, 'languages');
  assert.deepEqual(validateRoleChange({ email: ' A.B@KANGNAM.AC.KR ', role: 'helper' }), { ok: true, value: { email: 'a.b@kangnam.ac.kr', role: 'helper' } });
  assert.equal(validateRoleChange({ email: 'a@gmail.com', role: 'helper' }).field, 'email');
  assert.equal(validateRoleChange({ email: 'a@kangnam.ac.kr', role: 'root' }).field, 'role');
  assert.deepEqual(validateRoleChange({ userId: '7', role: 'student' }), { ok: true, value: { userId: 7, role: 'student' } });
  assert.equal(validateRoleChange({ userId: 0, role: 'student' }).field, 'userId');
  assert.equal(validateModeration({ kind: 'post', id: 1, action: 'nuke' }).field, 'action');
  assert.equal(validateModeration({ kind: 'question', id: 1, action: 'hide' }).field, 'kind');
  assert.deepEqual(queueItemView({ kind: 'post', id: '3', post_id: '3', post_title: 't', body: 'b', created_at: null, hidden_at: null, hidden_by: null, report_count: '2', reasons: ['spam', 'spam', 'bogus'] }).reasons, { spam: 2 });
});

test('admin is staff only: login required, students and helpers are refused, writes check the origin', async () => {
  const ctx = setup();
  assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=summary')).status, 401);
  const student = await login(ctx, 'stu@kangnam.ac.kr');
  const helper = await login(ctx, 'help@kangnam.ac.kr', 'helper');
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  for (const u of [student, helper]) {
    for (const op of ['summary', 'applications', 'members', 'reports']) {
      assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=' + op, { cookie: u.cookie })).status, 403, op);
    }
    assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: u.cookie, body: { userId: u.id, role: 'staff' } })).status, 403);
  }
  const s = await call(ctx.admin, 'GET', '/api/admin?op=summary', { cookie: staff.cookie });
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.counts, { pendingApplications: 0, helpers: 1, staff: 1, admins: 0, flaggedPosts: 0, flaggedComments: 0, waitingQuestions: 0 });
  assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=nope', { cookie: staff.cookie })).status, 404);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=summary', { cookie: staff.cookie, body: {} })).status, 405);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, origin: 'https://evil.test', body: { userId: student.id, role: 'staff' } })).status, 403);
  assert.equal(ctx.store.db.users.find((u) => u.id === student.id).role, 'student');
  assert.equal((await call(setup({ noStore: true }).admin, 'GET', '/api/admin?op=summary')).status, 503);
});

test('helper application: apply, see status, cancel, staff approves → helper role; reject keeps student', async () => {
  const ctx = setup();
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');

  assert.equal((await call(ctx.helperApply, 'GET', '/api/helper-apply')).status, 401);
  assert.deepEqual((await call(ctx.helperApply, 'GET', '/api/helper-apply', { cookie: a.cookie })).body, { role: 'student', application: null });
  assert.equal((await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: { languages: '', intro: 'x' } })).body.error.field, 'languages');

  const r1 = await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: apply });
  assert.equal(r1.status, 201, r1.text);
  assert.equal(r1.body.application.status, 'pending');
  const again = await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: { languages: 'ko', intro: 'second' } });
  assert.equal(again.status, 200);
  assert.equal(again.body.already, true);
  assert.equal(again.body.application.intro, apply.intro, 'one pending application at a time');

  // b applies then cancels
  assert.equal((await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: b.cookie, body: apply })).status, 201);
  assert.equal((await call(ctx.helperApply, 'DELETE', '/api/helper-apply', { cookie: b.cookie })).status, 200);
  assert.equal((await call(ctx.helperApply, 'DELETE', '/api/helper-apply', { cookie: b.cookie })).status, 404);
  assert.equal((await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: b.cookie, body: apply })).status, 201);

  const list = await call(ctx.admin, 'GET', '/api/admin?op=applications', { cookie: staff.cookie });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items.map((x) => x.userId), [a.id, b.id], 'oldest first');
  const [appA, appB] = list.body.items;
  assert.equal(appA.languages, apply.languages);
  assert.equal(appA.role, 'student');
  assert.ok(!('email' in appA) && !('email_hash' in appA));
  assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=summary', { cookie: staff.cookie })).body.counts.pendingApplications, 2);

  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appA.id } })).status, 400);
  const ok = await call(ctx.admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appA.id, approve: true } });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.body.user, { id: a.id, role: 'helper' });
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appA.id, approve: false } })).status, 409);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=decide', { cookie: staff.cookie, body: { id: appB.id, approve: false } })).status, 200);

  // the applicant sees the result; the session picks up the new role at once
  const me = await call(ctx.helperApply, 'GET', '/api/helper-apply', { cookie: a.cookie });
  assert.equal(me.body.role, 'helper');
  assert.equal(me.body.application.status, 'approved');
  assert.equal((await call(ctx.account.me, 'GET', '/api/me', { cookie: a.cookie })).body.user.role, 'helper');
  assert.equal((await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: apply })).body.error.code, 'already_helper');
  assert.equal((await call(ctx.helperApply, 'GET', '/api/helper-apply', { cookie: b.cookie })).body.application.status, 'rejected');
  assert.equal(ctx.store.db.users.find((u) => u.id === b.id).role, 'student');

  const decided = await call(ctx.admin, 'GET', '/api/admin?op=applications&status=decided', { cookie: staff.cookie });
  assert.deepEqual(decided.body.items.map((x) => [x.userId, x.status]).sort(), [[a.id, 'approved'], [b.id, 'rejected']].sort());
  assert.deepEqual((await call(ctx.admin, 'GET', '/api/admin?op=applications', { cookie: staff.cookie })).body.items, []);
  assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=applications&status=x', { cookie: staff.cookie })).status, 400);

  // a rejected student may apply again
  assert.equal((await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: b.cookie, body: apply })).status, 201);
});

test('roles: by school email or account id, never your own; members list has no email', async () => {
  const ctx = setup();
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const a = await login(ctx, 'a@kangnam.ac.kr');

  const byMail = await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { email: ' A@Kangnam.ac.kr ', role: 'helper' } });
  assert.equal(byMail.status, 200, byMail.text);
  assert.deepEqual(byMail.body.user, { id: a.id, role: 'helper' });
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { email: 'nobody@kangnam.ac.kr', role: 'helper' } })).body.error.code, 'not_registered');
  assert.equal(ctx.store.db.users.length, 2, 'an unknown email does not create an account');
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { email: 'x@gmail.com', role: 'helper' } })).body.error.field, 'email');

  const members = await call(ctx.admin, 'GET', '/api/admin?op=members', { cookie: staff.cookie });
  assert.deepEqual(members.body.items.map((m) => [m.id, m.role, m.me]), [[staff.id, 'staff', true], [a.id, 'helper', false]]);
  assert.ok(!JSON.stringify(members.body).includes('kangnam'));

  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: staff.id, role: 'student' } })).body.error.code, 'own_role');
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { email: 'staff@kangnam.ac.kr', role: 'student' } })).body.error.code, 'own_role');
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: 999, role: 'student' } })).status, 404);
  const back = await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: a.id, role: 'student' } });
  assert.deepEqual(back.body.user, { id: a.id, role: 'student' });
  assert.equal((await call(ctx.account.me, 'GET', '/api/me', { cookie: a.cookie })).body.user.role, 'student');
});

test('reports queue: reported and hidden posts and comments; hide, restore (clears reports), delete', async () => {
  const ctx = setup();
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const writer = await login(ctx, 'w@kangnam.ac.kr');
  const readers = [];
  for (const n of [1, 2, 3]) readers.push(await login(ctx, `r${n}@kangnam.ac.kr`));

  const post = (await call(ctx.board, 'POST', '/api/board', { cookie: writer.cookie, body: { requestId: randomUUID(), category: 'info', title: '광고', body: '싸게 팔아요 링크' } })).body.post;
  const calm = (await call(ctx.board, 'POST', '/api/board', { cookie: writer.cookie, body: { requestId: randomUUID(), category: 'life', title: '날씨', body: '추워요' } })).body.post;
  const comment = (await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: writer.cookie, body: { requestId: randomUUID(), postId: calm.id, body: '욕설 댓글' } })).body.comment;

  for (const r of readers) {
    assert.equal((await call(ctx.board, 'POST', '/api/board?action=report', { cookie: r.cookie, body: { postId: post.id, reason: 'spam' } })).status, 201);
  }
  assert.equal((await call(ctx.board, 'POST', '/api/board?action=report', { cookie: readers[0].cookie, body: { commentId: comment.id, reason: 'abuse' } })).status, 201);

  let q = await call(ctx.admin, 'GET', '/api/admin?op=reports', { cookie: staff.cookie });
  assert.equal(q.status, 200);
  assert.deepEqual(q.body.items.map((x) => [x.kind, x.id, x.hidden, x.reportCount]), [['post', post.id, true, 3], ['comment', comment.id, false, 1]]);
  assert.deepEqual(q.body.items[0].reasons, { spam: 3 });
  assert.equal(q.body.items[0].hiddenBy, 'reports');
  assert.equal(q.body.items[1].postTitle, '날씨');
  assert.equal(q.body.items[1].postId, calm.id);
  const counts = (await call(ctx.admin, 'GET', '/api/admin?op=summary', { cookie: staff.cookie })).body.counts;
  assert.equal(counts.flaggedPosts, 1);
  assert.equal(counts.flaggedComments, 1);

  // hide the comment, restore the post (= no problem: reports cleared, visible again)
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'comment', id: comment.id, action: 'hide' } })).status, 200);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'post', id: post.id, action: 'restore' } })).status, 200);
  q = await call(ctx.admin, 'GET', '/api/admin?op=reports', { cookie: staff.cookie });
  assert.deepEqual(q.body.items.map((x) => [x.kind, x.id, x.hidden, x.hiddenBy]), [['comment', comment.id, true, 'staff']]);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + post.id)).status, 200, 'restored post is public again');

  // delete the comment: it leaves the queue
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'comment', id: comment.id, action: 'delete' } })).status, 200);
  assert.deepEqual((await call(ctx.admin, 'GET', '/api/admin?op=reports', { cookie: staff.cookie })).body.items, []);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'comment', id: comment.id, action: 'hide' } })).status, 404);

  // delete a post
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'post', id: post.id, action: 'delete' } })).status, 200);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + post.id)).status, 404);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=moderate', { cookie: staff.cookie, body: { kind: 'post', id: post.id, action: 'restore' } })).status, 404);
});

test('withdrawal removes the applicant\'s applications', async () => {
  const ctx = setup();
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const a = await login(ctx, 'a@kangnam.ac.kr');
  assert.equal((await call(ctx.helperApply, 'POST', '/api/helper-apply', { cookie: a.cookie, body: apply })).status, 201);
  assert.equal((await call(ctx.account.me, 'DELETE', '/api/me', { cookie: a.cookie, body: { confirm: true } })).status, 200);
  assert.deepEqual((await call(ctx.admin, 'GET', '/api/admin?op=applications', { cookie: staff.cookie })).body.items, []);
});

test('admin role: opens the admin screen, answers questions; only an admin gives or takes staff and admin', async () => {
  const ctx = setup();
  const boss = await login(ctx, 'boss@kangnam.ac.kr', 'admin');
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const a = await login(ctx, 'a@kangnam.ac.kr');

  assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=summary', { cookie: boss.cookie })).body.counts.admins, 1);
  // staff: student ↔ helper only
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: a.id, role: 'helper' } })).status, 200);
  for (const role of ['staff', 'admin']) {
    const r = await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: a.id, role } });
    assert.equal(r.status, 403, role);
    assert.equal(r.body.error.code, 'admin_only');
  }
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: staff.cookie, body: { userId: boss.id, role: 'student' } })).body.error.code, 'admin_only', 'staff cannot demote an admin');
  // admin: any role but their own
  assert.deepEqual((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: boss.cookie, body: { email: 'a@kangnam.ac.kr', role: 'staff' } })).body.user, { id: a.id, role: 'staff' });
  assert.deepEqual((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: boss.cookie, body: { userId: staff.id, role: 'admin' } })).body.user, { id: staff.id, role: 'admin' });
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=role', { cookie: boss.cookie, body: { userId: boss.id, role: 'staff' } })).body.error.code, 'own_role');
  const members = await call(ctx.admin, 'GET', '/api/admin?op=members', { cookie: boss.cookie });
  assert.deepEqual(members.body.items.map((m) => [m.id, m.role]), [[boss.id, 'admin'], [staff.id, 'admin'], [a.id, 'staff']]);

  // an admin answers Q&A (moderator + answerer)
  const q = await call(ctx.account.questions, 'POST', '/api/questions', { cookie: (await login(ctx, 's@kangnam.ac.kr')).cookie, body: { requestId: randomUUID(), title: '수강신청', body: '언제 해요?', category: (await ctx.store.categories())[0], isPublic: true } });
  assert.equal(q.status, 201, q.text);
  const ans = await call(ctx.account.answers, 'POST', '/api/answers', { cookie: boss.cookie, body: { requestId: randomUUID(), questionId: q.body.question.id, body: '학사일정을 보세요' } });
  assert.equal(ans.status, 201, ans.text);
  assert.equal(ans.body.answer.authorRole, 'admin');
});