// 자유게시판 handler (api/board.js) against the in-memory store; login through the real Q&A account
// handlers so the session cookie is the same one the site uses. specs/005-free-board
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createBoardHandlers } from '../lib/board-handlers.js';
import { createCommunityHandlers } from '../lib/community-handlers.js';
import { REPORT_HIDE_AT } from '../lib/board-rules.js';
import { createFakeMailer, createMemoryStore } from './fakes.mjs';

const BASE = 'https://app.test';

function setup({ noStore = false, failing = false } = {}) {
  let clock = new Date('2026-12-08T03:00:00Z');
  const now = () => new Date(clock);
  const store = createMemoryStore();
  if (failing) store.listBoardPosts = async () => { throw new Error('db down'); };
  const mailer = createFakeMailer();
  const account = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env: { AUTH_SECRET: 's'.repeat(40) }, now });
  const { board } = createBoardHandlers({ getStore: () => (noStore ? null : store), now });
  const advance = (ms) => { clock = new Date(clock.getTime() + ms); };
  return { board, account, store, mailer, advance };
}

async function call(fn, method, path, { body, cookie, origin } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;
  const res = await fn(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}

/** Signs up a school account and returns { cookie, id }. role: student | helper | staff. */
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
  return { cookie: v.headers.get('set-cookie').split(';')[0], id: user.id };
}

const newPost = (over = {}) => ({ requestId: randomUUID(), category: 'info', title: '학생식당 메뉴 공유', body: '오늘 점심 돈가스 맛있어요', ...over });

async function writePost(ctx, user, over) {
  const r = await call(ctx.board, 'POST', '/api/board', { cookie: user.cookie, body: newPost(over) });
  assert.equal(r.status, 201, r.text);
  return r.body.post;
}

test('read without login, write needs login; list newest first with category filter and search', async () => {
  const ctx = setup();
  const empty = await call(ctx.board, 'GET', '/api/board');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, { items: [], next: null });

  const anon = await call(ctx.board, 'POST', '/api/board', { body: newPost() });
  assert.equal(anon.status, 401);
  assert.equal(anon.body.error.code, 'login_required');

  const a = await login(ctx, 'a@kangnam.ac.kr');
  const p1 = await writePost(ctx, a, { category: 'market', title: '자전거 팝니다', body: '3만원 50%_할인' });
  const p2 = await writePost(ctx, a, { category: 'meetup', title: 'Study group', body: 'Korean conversation' });
  assert.equal(p1.author, 'student');
  assert.equal(p1.mine, true);
  assert.ok(!JSON.stringify(p1).includes('a@kangnam'));

  const list = await call(ctx.board, 'GET', '/api/board');
  assert.deepEqual(list.body.items.map((p) => p.id), [p2.id, p1.id]);
  assert.equal(list.body.items[0].mine, false, 'not logged in → not mine');
  assert.ok(list.body.items[0].preview);
  assert.equal(list.body.items[0].body, undefined);

  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?cat=market')).body.items.map((p) => p.id), [p1.id]);
  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?q=study')).body.items.map((p) => p.id), [p2.id], 'case-insensitive');
  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?q=50%25_')).body.items.map((p) => p.id), [p1.id], '% and _ are literal');
  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?q=5_%25')).body.items, []);
  assert.equal((await call(ctx.board, 'GET', '/api/board?cat=nope')).status, 400);
  assert.equal((await call(ctx.board, 'GET', '/api/board?scope=mine')).status, 401);
  const mine = await call(ctx.board, 'GET', '/api/board?scope=mine', { cookie: a.cookie });
  assert.equal(mine.body.items.length, 2);
  assert.equal(mine.body.items[0].mine, true);
});

test('paging: 20 per page with a cursor', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  for (let i = 0; i < 10; i++) await writePost(ctx, a, { title: 'p' + i });
  ctx.advance(24 * 3600_000);
  for (let i = 10; i < 20; i++) await writePost(ctx, a, { title: 'p' + i });
  ctx.advance(24 * 3600_000); // 10 posts a day per account
  for (let i = 20; i < 25; i++) await writePost(ctx, a, { title: 'p' + i });
  const first = await call(ctx.board, 'GET', '/api/board');
  assert.equal(first.body.items.length, 20);
  assert.equal(first.body.items[0].title, 'p24');
  const second = await call(ctx.board, 'GET', '/api/board?before=' + first.body.next);
  assert.deepEqual(second.body.items.map((p) => p.title), ['p4', 'p3', 'p2', 'p1', 'p0']);
  assert.equal(second.body.next, null);
});

test('daily post limit (10/day, KST), same requestId is saved once and not counted twice', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const body = newPost();
  assert.equal((await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body })).status, 201);
  const again = await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body });
  assert.equal(again.status, 200, 'retry returns the same post');
  assert.equal(ctx.store.db.boardPosts.length, 1);
  for (let i = 1; i < 10; i++) await writePost(ctx, a);
  const over = await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body: newPost() });
  assert.equal(over.status, 429);
  assert.equal(over.body.error.code, 'board_post_limit');
  assert.equal(over.body.error.limit, 10);
  assert.equal(over.body.error.resetsAt, '2026-12-08T15:00:00.000Z');
  ctx.advance(12 * 3600_000); // past midnight in Korea
  assert.equal((await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body: newPost() })).status, 201);
});

test('bad input, unknown action, wrong method, other-site origin, no DB', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const bad = await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body: newPost({ category: '중고' }) });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.field, 'category');
  assert.equal((await call(ctx.board, 'GET', '/api/board?action=nope')).status, 404);
  assert.equal((await call(ctx.board, 'PUT', '/api/board')).status, 405);
  assert.equal((await call(ctx.board, 'GET', '/api/board?action=comment')).status, 405);
  const cross = await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body: newPost(), origin: 'https://evil.test' });
  assert.equal(cross.status, 403);
  assert.equal(cross.body.error.code, 'bad_origin');
  const big = await call(ctx.board, 'POST', '/api/board', { cookie: a.cookie, body: newPost({ body: 'x'.repeat(20_000) }) });
  assert.equal(big.status, 413);
  assert.equal((await call(setup({ noStore: true }).board, 'GET', '/api/board')).body.error.code, 'server_misconfigured');
  assert.equal((await call(setup({ failing: true }).board, 'GET', '/api/board')).body.error.code, 'db_unavailable');
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=999')).status, 404);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=abc')).body.error.code, 'post_not_found');
});

test('detail, edit and delete own post only', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const p = await writePost(ctx, a);

  const d = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  assert.equal(d.status, 200);
  assert.equal(d.body.post.body, '오늘 점심 돈가스 맛있어요');
  assert.deepEqual(d.body.can, { comment: false, manage: false, moderate: false, report: false });
  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: a.cookie })).body.can, { comment: true, manage: true, moderate: false, report: false });
  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: b.cookie })).body.can, { comment: true, manage: false, moderate: false, report: true });

  assert.equal((await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: b.cookie, body: { title: 'hacked' } })).status, 403);
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: staff.cookie, body: { title: 'hacked' } })).status, 403);
  const ed = await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: a.cookie, body: { title: '수정한 제목', category: 'life' } });
  assert.equal(ed.status, 200, ed.text);
  assert.equal(ed.body.post.title, '수정한 제목');
  assert.equal(ed.body.post.category, 'life');
  assert.equal(ed.body.post.edited, true);
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: a.cookie, body: { hidden: true } })).status, 403, 'authors cannot use moderator hide');

  assert.equal((await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: b.cookie })).status, 403);
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?id=' + p.id)).status, 401);
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: a.cookie })).status, 200);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id)).status, 404);
});

test('comments: any logged-in user, anonymous numbering, edit/delete own, comment count', async () => {
  const ctx = setup();
  const op = await login(ctx, 'op@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');
  const c = await login(ctx, 'c@kangnam.ac.kr');
  const p = await writePost(ctx, op);
  const comment = (u, body, requestId = randomUUID()) => call(ctx.board, 'POST', '/api/board?action=comment', { cookie: u.cookie, body: { requestId, postId: p.id, body } });

  assert.equal((await call(ctx.board, 'POST', '/api/board?action=comment', { body: { requestId: randomUUID(), postId: p.id, body: 'x' } })).status, 401);
  const c1 = await comment(c, '저도 궁금해요');
  assert.equal(c1.status, 201, c1.text);
  assert.deepEqual(c1.body.comment.author, { kind: 'student', no: 1 });
  const rid = randomUUID();
  assert.equal((await comment(b, '같이 가요', rid)).status, 201);
  assert.equal((await comment(b, '같이 가요', rid)).status, 200, 'retry saved once');
  await comment(op, '좋아요!');
  await comment(c, '몇 시에요?');
  assert.equal((await comment(c, '')).status, 400);
  const missing = await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: c.cookie, body: { requestId: randomUUID(), postId: 9999, body: 'x' } });
  assert.equal(missing.status, 404);

  const d = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  assert.deepEqual(d.body.comments.map((x) => x.author), [{ kind: 'student', no: 1 }, { kind: 'student', no: 2 }, { kind: 'op' }, { kind: 'student', no: 1 }]);
  assert.equal(d.body.post.commentCount, 4);
  assert.ok(!d.text.includes('author_id') && !d.text.includes('@kangnam'));

  const cid = c1.body.comment.id;
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + cid, { cookie: b.cookie, body: { body: 'x' } })).status, 403);
  const ed = await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + cid, { cookie: c.cookie, body: { body: '수정함' } });
  assert.equal(ed.body.comment.body, '수정함');
  assert.equal(ed.body.comment.edited, true);
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + cid, { cookie: op.cookie })).status, 403, 'post author cannot delete others\' comments');
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + cid, { cookie: c.cookie })).status, 200);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id)).body.comments.length, 3);
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + cid, { cookie: c.cookie })).body.error.code, 'comment_not_found');

  // daily comment limit
  for (let i = 0; i < 48; i++) assert.equal((await comment(b, 'c' + i)).status, 201); // b already wrote 1 (the retry was not counted)
  const lastRid = randomUUID();
  const last = await comment(b, 'the 50th', lastRid);
  assert.equal(last.status, 201);
  const over = await comment(b, 'one more');
  assert.equal(over.status, 429);
  assert.equal(over.body.error.code, 'board_comment_limit');
  // retrying the comment saved right at the limit returns it, not 429
  const retry = await comment(b, 'the 50th', lastRid);
  assert.equal(retry.status, 200, retry.text);
  assert.equal(retry.body.comment.id, last.body.comment.id);
  assert.deepEqual(retry.body.comment.author, { kind: 'student', no: 2 });

  // deleting the post removes its comments
  await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: op.cookie });
  assert.equal(ctx.store.db.boardComments.length, 0);
});

test('replies are one level, idempotent, anonymous, and retain safe context', async () => {
  const ctx = setup();
  const op = await login(ctx, 'op@kangnam.ac.kr');
  const replier = await login(ctx, 'reply@kangnam.ac.kr');
  const other = await login(ctx, 'other@kangnam.ac.kr');
  const quotaUser = await login(ctx, 'quota@kangnam.ac.kr');
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const p = await writePost(ctx, op);
  const p2 = await writePost(ctx, op, { title: '다른 글' });
  const send = (user, postId, body, parentCommentId, requestId = randomUUID()) => call(ctx.board, 'POST', '/api/board?action=comment', { cookie: user.cookie, body: { requestId, postId, body, ...(parentCommentId == null ? {} : { parentCommentId }) } });
  const root = (await send(op, p.id, '첫 댓글')).body.comment;
  const root2 = (await send(op, p.id, '두 번째 댓글')).body.comment;
  const rid = randomUUID();
  const reply = await send(replier, p.id, '첫 댓글에 답글', root.id, rid);
  assert.equal(reply.status, 201, reply.text);
  assert.equal(reply.body.comment.parentId, root.id);
  assert.deepEqual(reply.body.comment.author, { kind: 'student', no: 1 });
  const retry = await send(replier, p.id, '첫 댓글에 답글', root.id, rid);
  assert.equal(retry.status, 200, 'retry returns the same reply without using quota twice');
  assert.equal(retry.body.comment.id, reply.body.comment.id);
  const reused = await send(replier, p.id, '잘못 연결된 재시도', root2.id, rid);
  assert.equal(reused.status, 409);
  assert.equal(reused.body.error.code, 'request_reused');
  assert.ok(!reused.text.includes('첫 댓글에 답글'));
  assert.equal((await send(replier, p.id, '답글에 답글', reply.body.comment.id)).status, 400, 'only one reply level');
  assert.equal((await send(replier, p2.id, '다른 글의 댓글에 답글', root.id)).status, 404, 'cross-post parent refused');
  assert.equal((await send(replier, p.id, '없는 댓글에 답글', 99999)).status, 404);
  const d = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  assert.deepEqual(d.body.comments.map((c) => [c.id, c.parentId]), [[root.id, null], [root2.id, null], [reply.body.comment.id, root.id]]);
  assert.equal(d.body.post.commentCount, 3);
  assert.ok(!d.text.includes('reply@kangnam') && !d.text.includes('author_id'));
  for (let i = 0; i < 50; i++) assert.equal((await send(quotaUser, p2.id, '추가 댓글 ' + i)).status, 201);
  const over = await send(quotaUser, p.id, '한도 초과 답글', root2.id);
  assert.equal(over.status, 429, 'replies share the daily comment limit');
  assert.equal(over.body.error.code, 'board_comment_limit');

  // A hidden parent hides its whole thread from the public, but moderators retain context.
  const reply2 = await send(other, p.id, '숨길 댓글의 답글', root2.id);
  assert.equal(reply2.status, 201);
  await call(ctx.board, 'POST', '/api/board?action=report', { cookie: other.cookie, body: { commentId: root.id, reason: 'other' } });
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + root2.id, { cookie: staff.cookie, body: { hidden: true } })).status, 200);
  assert.equal((await send(replier, p.id, '숨겨진 곳에 답글', root2.id)).body.error.code, 'comment_not_found');
  const publicView = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  assert.ok(!publicView.body.comments.some((c) => c.id === root2.id || c.id === reply2.body.comment.id));
  assert.ok(publicView.body.comments.some((c) => c.id === root.id));
  const modView = await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: staff.cookie });
  assert.ok(modView.body.comments.some((c) => c.id === root2.id && c.hidden));
  assert.ok(modView.body.comments.some((c) => c.id === reply2.body.comment.id));

  // Deleting a parent with replies leaves a tombstone and preserves reports/replies.
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + root.id, { cookie: op.cookie })).status, 200);
  assert.equal(ctx.store.db.boardComments.find((c) => c.id === root.id).deleted_at instanceof Date, true);
  assert.ok(ctx.store.db.boardReports.some((r) => r.comment_id === root.id));
  const afterDelete = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  const tombstone = afterDelete.body.comments.find((c) => c.id === root.id);
  assert.equal(tombstone.deleted, true);
  assert.equal(tombstone.body, '');
  assert.deepEqual(tombstone.author, { kind: 'gone' });
  assert.ok(afterDelete.body.comments.some((c) => c.id === reply.body.comment.id), 'reply survives parent deletion');
  assert.equal(afterDelete.body.post.commentCount, 1, 'deleted parent is not counted');
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + root.id, { cookie: op.cookie, body: { body: 'resurrect' } })).status, 404);
});

test('comment labels stay the same after a comment is deleted or its author withdraws', async () => {
  const ctx = setup();
  const op = await login(ctx, 'op@kangnam.ac.kr');
  const s2 = await login(ctx, 's2@kangnam.ac.kr');
  const s3 = await login(ctx, 's3@kangnam.ac.kr');
  const s4 = await login(ctx, 's4@kangnam.ac.kr');
  const s5 = await login(ctx, 's5@kangnam.ac.kr');
  const p = await writePost(ctx, op);
  const comment = async (u, body) => (await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: u.cookie, body: { requestId: randomUUID(), postId: p.id, body } })).body.comment;
  const labels = async () => (await call(ctx.board, 'GET', '/api/board?id=' + p.id)).body.comments.map((c) => [c.body, c.author]);
  const first = await comment(s2, 's2 first');
  await comment(s3, 's3');
  await comment(op, 'op');
  await comment(s2, 's2 again');
  await comment(s4, 's4');

  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + first.id, { cookie: s2.cookie })).status, 200);
  assert.deepEqual(await labels(), [
    ['s3', { kind: 'student', no: 2 }], ['op', { kind: 'op' }], ['s2 again', { kind: 'student', no: 1 }], ['s4', { kind: 'student', no: 3 }],
  ]);

  // every comment of s2 gone: their number stays taken, a new commenter gets the next one
  const again = (await call(ctx.board, 'GET', '/api/board?id=' + p.id)).body.comments.find((c) => c.body === 's2 again');
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + again.id, { cookie: s2.cookie })).status, 200);
  assert.deepEqual((await comment(s5, 's5')).author, { kind: 'student', no: 4 });
  assert.deepEqual((await comment(s2, 's2 back')).author, { kind: 'student', no: 1 }, 'same person, same number on this post');

  // withdrawal: the withdrawn commenter and the post author keep their labels, nobody shifts
  assert.equal((await call(ctx.account.me, 'DELETE', '/api/me', { cookie: s3.cookie, body: { confirm: true } })).status, 200);
  assert.equal((await call(ctx.account.me, 'DELETE', '/api/me', { cookie: op.cookie, body: { confirm: true } })).status, 200);
  assert.deepEqual(await labels(), [
    ['s3', { kind: 'student', no: 2 }], ['op', { kind: 'op' }], ['s4', { kind: 'student', no: 3 }],
    ['s5', { kind: 'student', no: 4 }], ['s2 back', { kind: 'student', no: 1 }],
  ]);
  const s6 = await login(ctx, 's6@kangnam.ac.kr');
  assert.deepEqual((await comment(s6, 's6')).author, { kind: 'student', no: 5 }, 'withdrawn numbers are not reused');

  // the same person gets a separate number on another post
  const p2 = await writePost(ctx, s4);
  const c = await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: s2.cookie, body: { requestId: randomUUID(), postId: p2.id, body: 'x' } });
  assert.deepEqual(c.body.comment.author, { kind: 'student', no: 1 });
});

test('a comment requestId reused on another post is refused, not answered with the other comment', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');
  const p1 = await writePost(ctx, a);
  const p2 = await writePost(ctx, a);
  const rid = randomUUID();
  const send = (postId, body) => call(ctx.board, 'POST', '/api/board?action=comment', { cookie: b.cookie, body: { requestId: rid, postId, body } });
  assert.equal((await send(p1.id, 'on P1')).status, 201);
  const reused = await send(p2.id, 'on P2');
  assert.equal(reused.status, 409, reused.text);
  assert.equal(reused.body.error.code, 'request_reused');
  assert.ok(!reused.text.includes('on P1'));
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p2.id)).body.comments.length, 0);
  const same = await send(p1.id, 'on P1');
  assert.equal(same.status, 200);
  assert.equal(same.body.comment.body, 'on P1');
  assert.equal(ctx.store.db.boardComments.length, 1);
  // another user may use the same id
  assert.equal((await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: a.cookie, body: { requestId: rid, postId: p2.id, body: 'mine' } })).status, 201);
});

test('hidden posts and comments cannot be deleted by their author until a moderator reviews them', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');
  const rs = [];
  for (const n of ['r1', 'r2', 'r3']) rs.push(await login(ctx, n + '@kangnam.ac.kr'));
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const p = await writePost(ctx, a);
  const cm = (await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: b.cookie, body: { requestId: randomUUID(), postId: p.id, body: '욕설' } })).body.comment;

  // comment hidden by reports
  for (const r of rs) await call(ctx.board, 'POST', '/api/board?action=report', { cookie: r.cookie, body: { commentId: cm.id, reason: 'abuse' } });
  const delC = await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + cm.id, { cookie: b.cookie });
  assert.equal(delC.status, 409, delC.text);
  assert.equal(delC.body.error.code, 'board_under_review');
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: staff.cookie })).body.comments[0].reportCount, 3, 'reports kept');

  // post hidden by reports
  for (const r of rs) await call(ctx.board, 'POST', '/api/board?action=report', { cookie: r.cookie, body: { postId: p.id, reason: 'spam' } });
  const delP = await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: a.cookie });
  assert.equal(delP.status, 409, delP.text);
  assert.equal(delP.body.error.code, 'board_under_review');
  const q = await call(ctx.board, 'GET', '/api/board?scope=moderation', { cookie: staff.cookie });
  assert.ok(q.body.items.some((x) => x.id === p.id && x.reportCount === 3), 'still in the moderation queue');
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: b.cookie })).status, 404, 'others still cannot see it');

  // staff hide by hand: same rule
  await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: staff.cookie, body: { hidden: false } });
  await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: staff.cookie, body: { hidden: true } });
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: a.cookie })).body.error.code, 'board_under_review');

  // after review (unhidden) the author may delete again
  await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: staff.cookie, body: { hidden: false } });
  await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + cm.id, { cookie: staff.cookie, body: { hidden: false } });
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?action=comment&id=' + cm.id, { cookie: b.cookie })).status, 200);
  assert.equal((await call(ctx.board, 'DELETE', '/api/board?id=' + p.id, { cookie: a.cookie })).status, 200);
});

test('likes: one per user, toggles, needs login', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');
  const p = await writePost(ctx, a);
  const like = (u, m = 'PUT') => call(ctx.board, m, '/api/board?action=like&id=' + p.id, { cookie: u?.cookie });
  assert.equal((await like(null)).status, 401);
  assert.deepEqual((await like(b)).body, { likeCount: 1, likedByMe: true });
  assert.deepEqual((await like(b)).body, { likeCount: 1, likedByMe: true }, 'twice is still one');
  assert.deepEqual((await like(a)).body, { likeCount: 2, likedByMe: true });
  assert.deepEqual((await like(b, 'DELETE')).body, { likeCount: 1, likedByMe: false });
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: a.cookie })).body.post.likedByMe, true);
  assert.equal((await call(ctx.board, 'GET', '/api/board')).body.items[0].likeCount, 1);
  assert.equal((await call(ctx.board, 'PUT', '/api/board?action=like&id=999', { cookie: a.cookie })).status, 404);
});

test(`reports: one per user, not own, auto-hide at ${REPORT_HIDE_AT}; hidden only for author and moderators`, async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const users = [];
  for (const n of ['r1', 'r2', 'r3']) users.push(await login(ctx, n + '@kangnam.ac.kr'));
  const helper = await login(ctx, 'helper@kangnam.ac.kr', 'helper');
  const p = await writePost(ctx, a, { title: '광고 광고' });
  const report = (u, body) => call(ctx.board, 'POST', '/api/board?action=report', { cookie: u?.cookie, body });

  assert.equal((await report(null, { postId: p.id })).status, 401);
  const own = await report(a, { postId: p.id });
  assert.equal(own.status, 400);
  assert.equal(own.body.error.code, 'own_content');
  assert.equal((await report(users[0], { postId: p.id, reason: 'boring' })).status, 400);

  assert.deepEqual((await report(users[0], { postId: p.id, reason: 'spam' })).body, { ok: true, already: false, hidden: false });
  assert.deepEqual((await report(users[0], { postId: p.id })).body, { ok: true, already: true, hidden: false }, 'same user counts once');
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: users[0].cookie })).body.post.reportedByMe, true);
  await report(users[1], { postId: p.id });
  const third = await report(users[2], { postId: p.id });
  assert.equal(third.status, 201);
  assert.equal(third.body.hidden, true);

  // hidden: gone for the public and other students, still there (marked) for the author and moderators
  assert.equal((await call(ctx.board, 'GET', '/api/board')).body.items.length, 0);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id)).status, 404);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: users[0].cookie })).status, 404);
  assert.equal((await call(ctx.board, 'PUT', '/api/board?action=like&id=' + p.id, { cookie: users[0].cookie })).status, 404);
  const mine = await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: a.cookie });
  assert.equal(mine.body.post.hidden, true);
  assert.equal(mine.body.post.reportCount, undefined, 'report count is for moderators');
  const mod = await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: helper.cookie });
  assert.equal(mod.body.post.hidden, true);
  assert.equal(mod.body.post.reportCount, 3);
  assert.equal(mod.body.post.hiddenBy, 'reports');
  assert.equal(mod.body.can.moderate, true);

  // moderation queue
  assert.equal((await call(ctx.board, 'GET', '/api/board?scope=moderation', { cookie: users[0].cookie })).status, 403);
  const queue = await call(ctx.board, 'GET', '/api/board?scope=moderation', { cookie: helper.cookie });
  assert.deepEqual(queue.body.items.map((x) => x.id), [p.id]);

  // moderator restores: visible again and the report count starts over
  const un = await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: helper.cookie, body: { hidden: false } });
  assert.equal(un.status, 200, un.text);
  assert.equal(un.body.post.hidden, false);
  assert.equal(un.body.post.reportCount, 0);
  assert.equal((await call(ctx.board, 'GET', '/api/board')).body.items.length, 1);
  assert.equal((await report(users[0], { postId: p.id })).body.hidden, false);

  // moderator hides by hand
  const hide = await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: helper.cookie, body: { hidden: true } });
  assert.equal(hide.body.post.hiddenBy, 'staff');
  assert.equal((await call(ctx.board, 'GET', '/api/board')).body.items.length, 0);
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?id=' + p.id, { cookie: users[1].cookie, body: { hidden: false } })).status, 404, 'cannot even see it');
});

test('comment reports and moderator hide: hidden comments drop out for others, numbering stays', async () => {
  const ctx = setup();
  const op = await login(ctx, 'op@kangnam.ac.kr');
  const bad = await login(ctx, 'bad@kangnam.ac.kr');
  const nice = await login(ctx, 'nice@kangnam.ac.kr');
  const rs = [];
  for (const n of ['r1', 'r2', 'r3']) rs.push(await login(ctx, n + '@kangnam.ac.kr'));
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  const p = await writePost(ctx, op);
  const comment = (u, body) => call(ctx.board, 'POST', '/api/board?action=comment', { cookie: u.cookie, body: { requestId: randomUUID(), postId: p.id, body } });
  const badC = (await comment(bad, '욕설')).body.comment;
  await comment(nice, '좋은 정보 감사합니다');

  for (const r of rs) await call(ctx.board, 'POST', '/api/board?action=report', { cookie: r.cookie, body: { commentId: badC.id, reason: 'abuse' } });
  const pub = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  assert.equal(pub.body.comments.length, 1);
  assert.deepEqual(pub.body.comments[0].author, { kind: 'student', no: 2 }, 'numbers do not shift');
  assert.equal(pub.body.post.commentCount, 1);
  const own = await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: bad.cookie });
  assert.equal(own.body.comments.length, 2);
  assert.equal(own.body.comments[0].hidden, true);
  const st = await call(ctx.board, 'GET', '/api/board?id=' + p.id, { cookie: staff.cookie });
  assert.equal(st.body.comments[0].reportCount, 3);
  assert.deepEqual((await call(ctx.board, 'GET', '/api/board?scope=moderation', { cookie: staff.cookie })).body.items.map((x) => x.id), [p.id]);

  assert.equal((await call(ctx.board, 'POST', '/api/board?action=report', { cookie: nice.cookie, body: { commentId: badC.id } })).status, 404, 'others cannot see it any more');
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + badC.id, { cookie: nice.cookie, body: { hidden: false } })).status, 404);
  const restore = await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + badC.id, { cookie: staff.cookie, body: { hidden: false } });
  assert.equal(restore.status, 200, restore.text);
  assert.equal(restore.body.comment.hidden, false);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id)).body.comments.length, 2);
  const hide = await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + badC.id, { cookie: staff.cookie, body: { hidden: true } });
  assert.equal(hide.body.comment.hiddenBy, 'staff');
  assert.equal((await call(ctx.board, 'PATCH', '/api/board?action=comment&id=' + badC.id, { cookie: bad.cookie, body: { hidden: false } })).status, 403);
});

test('withdrawal keeps posts anonymous (no author), drops likes', async () => {
  const ctx = setup();
  const a = await login(ctx, 'a@kangnam.ac.kr');
  const b = await login(ctx, 'b@kangnam.ac.kr');
  const p = await writePost(ctx, a);
  await call(ctx.board, 'PUT', '/api/board?action=like&id=' + p.id, { cookie: b.cookie });
  await call(ctx.board, 'POST', '/api/board?action=comment', { cookie: a.cookie, body: { requestId: randomUUID(), postId: p.id, body: 'op comment' } });
  const del = await call(ctx.account.me, 'DELETE', '/api/me', { cookie: b.cookie, body: { confirm: true } });
  assert.equal(del.status, 200);
  assert.equal((await call(ctx.board, 'GET', '/api/board?id=' + p.id)).body.post.likeCount, 0);
  await call(ctx.account.me, 'DELETE', '/api/me', { cookie: a.cookie, body: { confirm: true } });
  const d = await call(ctx.board, 'GET', '/api/board?id=' + p.id);
  assert.equal(d.status, 200, 'post stays');
  assert.equal(d.body.post.mine, false);
  assert.deepEqual(d.body.comments[0].author, { kind: 'op' }, 'a withdrawn author keeps the label');
});
