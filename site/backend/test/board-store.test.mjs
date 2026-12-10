// The real 자유게시판 SQL (board-store.js via createPgStore) against a LOCAL PostgreSQL, through the handlers.
// Runs only with COMMUNITY_DB_TEST=1 and a localhost DATABASE_URL (after `npm run db:setup`):
//   $env:COMMUNITY_DB_TEST='1'; node --test backend/test/board-store.test.mjs
// Everything it creates is deleted at the end. specs/005-free-board

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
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

test('board store on local PostgreSQL: posts, search, comments, likes, reports, hide, withdrawal', { skip: !enabled && 'set COMMUNITY_DB_TEST=1 with a local DATABASE_URL' }, async () => {
  const sql = getSql(process.env);
  const store = createPgStore(sql);
  const mailer = createFakeMailer();
  const secret = randomBytes(24).toString('hex');
  let clock = new Date();
  const now = () => new Date(clock);
  const account = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env: { AUTH_SECRET: secret }, now });
  const { board } = createBoardHandlers({ getStore: () => store, now });
  const tag = randomBytes(4).toString('hex');
  const call = async (fn, method, path, { body, cookie } = {}) => {
    const res = await fn(new Request('https://t.test' + path, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: body && JSON.stringify(body) }));
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text, cookie: res.headers.get('set-cookie') };
  };
  const userIds = [];
  const login = async (local, role = 'student') => {
    const email = `${local}-${tag}@kangnam.ac.kr`;
    assert.equal((await call(account.authCode, 'POST', '/api/auth-code', { body: { email } })).status, 200);
    const v = await call(account.authVerify, 'POST', '/api/auth-verify', { body: { email, password: 'pass1234', code: mailer.sent.at(-1).code } });
    assert.equal(v.status, 200, v.text);
    const [{ id }] = await sql.query('SELECT id FROM users WHERE email_hash = $1', [emailHash(secret, email)]);
    userIds.push(id);
    if (role !== 'student') await sql.query('UPDATE users SET role = $2 WHERE id = $1', [id, role]);
    return { cookie: v.cookie.split(';')[0] };
  };
  const postIds = [];
  try {
    const a = await login('a');
    const b = await login('b');
    const r = [await login('r1'), await login('r2'), await login('r3')];
    const staff = await login('staff', 'staff');

    const pb = { requestId: randomUUID(), category: 'market', title: `자전거 ${tag}`, body: '50%_할인 3만원' };
    const p1 = await call(board, 'POST', '/api/board', { cookie: a.cookie, body: pb });
    assert.equal(p1.status, 201, p1.text);
    postIds.push(p1.body.post.id);
    assert.equal((await call(board, 'POST', '/api/board', { cookie: a.cookie, body: pb })).status, 200, 'same requestId');
    const p2 = await call(board, 'POST', '/api/board', { cookie: a.cookie, body: { ...pb, requestId: randomUUID(), category: 'meetup', title: `Study ${tag}` } });
    postIds.push(p2.body.post.id);
    const id = p1.body.post.id;

    const s = await call(board, 'GET', `/api/board?q=${encodeURIComponent(tag)}`);
    assert.deepEqual(s.body.items.map((x) => x.id), [p2.body.post.id, id], 'newest first');
    assert.deepEqual((await call(board, 'GET', `/api/board?q=${encodeURIComponent(tag)}&cat=market`)).body.items.map((x) => x.id), [id]);
    assert.deepEqual((await call(board, 'GET', `/api/board?q=${encodeURIComponent('study ' + tag)}`)).body.items.map((x) => x.id), [p2.body.post.id], 'ILIKE');
    assert.equal((await call(board, 'GET', '/api/board?q=' + encodeURIComponent('0%_할')).then((x) => x.body.items.some((i) => i.id === id))), true);

    const ed = await call(board, 'PATCH', '/api/board?id=' + id, { cookie: a.cookie, body: { title: `팝니다 ${tag}` } });
    assert.equal(ed.body.post.edited, true);
    assert.equal(ed.body.post.category, 'market');
    assert.equal((await call(board, 'PATCH', '/api/board?id=' + id, { cookie: b.cookie, body: { title: 'x' } })).status, 403);

    const cm = (u, body, requestId = randomUUID(), parentCommentId = null, postId = id) => call(board, 'POST', '/api/board?action=comment', { cookie: u.cookie, body: { requestId, postId, body, ...(parentCommentId == null ? {} : { parentCommentId }) } });
    const c1 = await cm(b, '얼마예요?');
    assert.equal(c1.status, 201, c1.text);
    await cm(a, '3만원이요');
    const c3 = await cm(r[0], '저도 관심 있어요');
    const replyRoot = await cm(a, '답글이 달릴 댓글');
    const reply = await cm(r[0], '실제 PostgreSQL 답글', randomUUID(), replyRoot.body.comment.id);
    assert.equal(reply.status, 201, reply.text);
    assert.equal(reply.body.comment.parentId, replyRoot.body.comment.id);
    assert.equal((await cm(r[1], '다른 글의 댓글에 답글', randomUUID(), replyRoot.body.comment.id, p2.body.post.id)).status, 404);
    await assert.rejects(
      sql.query('INSERT INTO board_comments (post_id, parent_comment_id, author_id, request_id, body) VALUES ($1, $2, $3, $4, $5)',
        [p2.body.post.id, replyRoot.body.comment.id, userIds[1], randomUUID(), 'cross-post FK check']),
      (e) => e.code === '23503',
      'composite foreign key rejects a parent from another post',
    );
    assert.equal((await call(board, 'DELETE', '/api/board?action=comment&id=' + replyRoot.body.comment.id, { cookie: a.cookie })).status, 200);
    const replyDetail = await call(board, 'GET', '/api/board?id=' + id);
    assert.equal(replyDetail.body.comments.find((c) => c.id === replyRoot.body.comment.id).deleted, true);
    assert.ok(replyDetail.body.comments.some((c) => c.id === reply.body.comment.id), 'reply survives deleting its parent');
    const d = await call(board, 'GET', '/api/board?id=' + id);
    assert.deepEqual(d.body.comments.map((c) => c.author), [{ kind: 'student', no: 1 }, { kind: 'op' }, { kind: 'student', no: 2 }, { kind: 'gone' }, { kind: 'student', no: 2 }]);
    assert.equal(d.body.post.commentCount, 4);
    assert.equal((await call(board, 'PATCH', '/api/board?action=comment&id=' + c1.body.comment.id, { cookie: b.cookie, body: { body: '얼마인가요?' } })).body.comment.edited, true);

    // stored labels: deleting b's comment does not renumber r[0]; b comes back as 유학생1
    const tmp = await cm(r[1], '지울 댓글');
    assert.deepEqual(tmp.body.comment.author, { kind: 'student', no: 3 });
    const bTmp = await cm(b, '잠깐만요');
    assert.equal((await call(board, 'DELETE', '/api/board?action=comment&id=' + c1.body.comment.id, { cookie: b.cookie })).status, 200);
    assert.equal((await call(board, 'DELETE', '/api/board?action=comment&id=' + bTmp.body.comment.id, { cookie: b.cookie })).status, 200);
    assert.equal((await call(board, 'DELETE', '/api/board?action=comment&id=' + tmp.body.comment.id, { cookie: r[1].cookie })).status, 200);
    assert.deepEqual((await call(board, 'GET', '/api/board?id=' + id)).body.comments.map((c) => c.author), [{ kind: 'op' }, { kind: 'student', no: 2 }, { kind: 'gone' }, { kind: 'student', no: 2 }]);
    assert.deepEqual((await cm(b, '다시 왔어요')).body.comment.author, { kind: 'student', no: 1 });

    // requestId reused on another post → 409; retry on the same post → the saved comment
    const rid = randomUUID();
    assert.equal((await cm(b, '재시도', rid)).status, 201);
    assert.equal((await cm(b, '재시도', rid)).status, 200);
    const reused = await call(board, 'POST', '/api/board?action=comment', { cookie: b.cookie, body: { requestId: rid, postId: p2.body.post.id, body: 'x' } });
    assert.equal(reused.status, 409, reused.text);
    assert.equal(reused.body.error.code, 'request_reused');

    assert.deepEqual((await call(board, 'PUT', '/api/board?action=like&id=' + id, { cookie: b.cookie })).body, { likeCount: 1, likedByMe: true });
    assert.deepEqual((await call(board, 'PUT', '/api/board?action=like&id=' + id, { cookie: b.cookie })).body, { likeCount: 1, likedByMe: true });
    assert.deepEqual((await call(board, 'DELETE', '/api/board?action=like&id=' + id, { cookie: b.cookie })).body, { likeCount: 0, likedByMe: false });

    // comment report → auto-hide at 3, numbering stays, restore clears reports
    const cid = c3.body.comment.id;
    for (const u of [a, b, r[1]]) assert.equal((await call(board, 'POST', '/api/board?action=report', { cookie: u.cookie, body: { commentId: cid, reason: 'spam' } })).status, 201);
    assert.equal((await call(board, 'POST', '/api/board?action=report', { cookie: r[1].cookie, body: { commentId: cid } })).status, 404, 'hidden now');
    assert.equal((await call(board, 'GET', '/api/board?id=' + id)).body.comments.length, 5);
    assert.equal((await call(board, 'GET', '/api/board?id=' + id)).body.post.commentCount, 4);
    const st = await call(board, 'GET', '/api/board?id=' + id, { cookie: staff.cookie });
    assert.equal(st.body.comments.find((c) => c.id === cid).reportCount, 3);
    assert.equal((await call(board, 'DELETE', '/api/board?action=comment&id=' + cid, { cookie: r[0].cookie })).body.error.code, 'board_under_review');
    assert.equal((await call(board, 'PATCH', '/api/board?action=comment&id=' + cid, { cookie: staff.cookie, body: { hidden: false } })).body.comment.reportCount, 0);

    // post report → auto-hide; moderation queue; restore
    for (const u of r) await call(board, 'POST', '/api/board?action=report', { cookie: u.cookie, body: { postId: id, reason: 'abuse' } });
    const again = await call(board, 'POST', '/api/board?action=report', { cookie: b.cookie, body: { postId: id } });
    assert.equal(again.status, 404);
    assert.equal((await call(board, 'GET', '/api/board?id=' + id)).status, 404);
    assert.equal((await call(board, 'GET', '/api/board?id=' + id, { cookie: a.cookie })).body.post.hidden, true);
    const q = await call(board, 'GET', '/api/board?scope=moderation', { cookie: staff.cookie });
    assert.ok(q.body.items.some((x) => x.id === id && x.reportCount === 3 && x.hiddenBy === 'reports'));
    assert.equal((await call(board, 'DELETE', '/api/board?id=' + id, { cookie: a.cookie })).status, 409, 'author cannot delete while hidden');
    assert.equal((await call(board, 'PATCH', '/api/board?id=' + id, { cookie: staff.cookie, body: { hidden: false } })).body.post.hidden, false);
    assert.equal((await call(board, 'GET', '/api/board?id=' + id)).status, 200);

    // daily limit lives in the shared usage table (new usage kind must pass the CHECK constraint)
    const [{ count }] = await sql.query(`SELECT count::int FROM usage WHERE scope = $1 AND kind = 'board_post'`, ['user:' + userIds[0]]);
    assert.equal(count, 2);

    // withdrawal: post stays with no author
    assert.equal((await call(account.me, 'DELETE', '/api/me', { cookie: a.cookie, body: { confirm: true } })).status, 200);
    const after = await call(board, 'GET', '/api/board?id=' + id);
    assert.equal(after.status, 200);
    assert.deepEqual(after.body.comments.map((c) => c.author), [{ kind: 'op' }, { kind: 'student', no: 2 }, { kind: 'gone' }, { kind: 'student', no: 2 }, { kind: 'student', no: 1 }, { kind: 'student', no: 1 }], 'withdrawn author keeps their saved label');

    assert.equal((await call(board, 'DELETE', '/api/board?id=' + p2.body.post.id, { cookie: b.cookie })).status, 403, 'nobody owns it now');
  } finally {
    if (postIds.length) await sql.query('DELETE FROM board_posts WHERE id = ANY($1::bigint[])', [postIds]);
    if (userIds.length) {
      await sql.query('DELETE FROM usage WHERE scope = ANY($1::text[])', [userIds.map((i) => 'user:' + i)]);
      await sql.query('DELETE FROM users WHERE id = ANY($1::bigint[])', [userIds]);
    }
    await sql.end?.();
  }
});
