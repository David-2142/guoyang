// 자유게시판 rules (pure functions). specs/005-free-board
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  BOARD_CATEGORIES, BOARD_LIMITS, authorNumbers, canDelete, canManage, canModerate, canReport, canSee, commentView,
  parseBoardListQuery, postView, validateComment, validateCommentPatch, validatePost, validatePostPatch,
  validateReport,
} from '../lib/board-rules.js';

const student = { id: 1, role: 'student' };
const other = { id: 2, role: 'student' };
const helper = { id: 3, role: 'helper' };
const staff = { id: 4, role: 'staff' };

test('validatePost: category code, title ≤100, body ≤3000, trimmed, requestId UUID', () => {
  const ok = validatePost({ requestId: randomUUID().toUpperCase(), category: 'market', title: '  자전거 팝니다 ', body: ' 3만원 ' });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.title, '자전거 팝니다');
  assert.equal(ok.value.body, '3만원');
  assert.equal(ok.value.requestId, ok.value.requestId.toLowerCase());
  assert.deepEqual(BOARD_CATEGORIES, ['info', 'market', 'meetup', 'life', 'etc']);

  const base = { requestId: randomUUID(), category: 'info', title: 't', body: 'b' };
  assert.equal(validatePost({ ...base, requestId: 'x' }).field, 'requestId');
  assert.equal(validatePost({ ...base, category: '주거' }).field, 'category');
  assert.equal(validatePost({ ...base, title: '   ' }).field, 'title');
  assert.equal(validatePost({ ...base, title: '가'.repeat(101) }).field, 'title');
  assert.equal(validatePost({ ...base, title: '가'.repeat(100) }).ok, true);
  assert.equal(validatePost({ ...base, body: 'a'.repeat(BOARD_LIMITS.body + 1) }).field, 'body');
  assert.equal(validatePost({ ...base, body: 42 }).field, 'body');
  assert.equal(validatePost({ ...base, body: 'a\u0000b' }).value.body, 'ab');
  // emoji count as one character each
  assert.equal(validatePost({ ...base, title: '😀'.repeat(100) }).ok, true);
});

test('validatePostPatch: author edit or moderator hide, never both or empty', () => {
  assert.deepEqual(validatePostPatch({ title: ' 새 제목 ' }).value, { kind: 'edit', title: '새 제목' });
  assert.deepEqual(validatePostPatch({ category: 'life', body: 'x' }).value, { kind: 'edit', category: 'life', body: 'x' });
  assert.deepEqual(validatePostPatch({ hidden: true }).value, { kind: 'hide', hidden: true });
  assert.equal(validatePostPatch({ hidden: true, title: 'x' }).ok, false);
  assert.equal(validatePostPatch({ hidden: 'yes' }).ok, false);
  assert.equal(validatePostPatch({}).ok, false);
  assert.equal(validatePostPatch({ category: 'nope' }).field, 'category');
  assert.equal(validatePostPatch({ title: '' }).field, 'title');
});

test('validateComment / validateCommentPatch / validateReport', () => {
  const c = validateComment({ requestId: randomUUID(), postId: '12', body: ' 저도요 ' });
  assert.deepEqual({ postId: c.value.postId, parentCommentId: c.value.parentCommentId, body: c.value.body }, { postId: 12, parentCommentId: undefined, body: '저도요' });
  const reply = validateComment({ requestId: randomUUID(), postId: '12', parentCommentId: '7', body: ' 저도요 ' });
  assert.deepEqual({ postId: reply.value.postId, parentCommentId: reply.value.parentCommentId }, { postId: 12, parentCommentId: 7 });
  assert.equal(validateComment({ requestId: randomUUID(), postId: 12, parentCommentId: '0', body: 'x' }).field, 'parentCommentId');
  assert.equal(validateComment({ requestId: randomUUID(), postId: 0, body: 'x' }).field, 'postId');
  assert.equal(validateComment({ requestId: randomUUID(), postId: 1, body: 'a'.repeat(1001) }).field, 'body');
  assert.deepEqual(validateCommentPatch({ body: 'y' }).value, { kind: 'edit', body: 'y' });
  assert.deepEqual(validateCommentPatch({ hidden: false }).value, { kind: 'hide', hidden: false });
  assert.equal(validateCommentPatch({}).ok, false);

  assert.deepEqual(validateReport({ postId: 5 }).value, { postId: 5, reason: 'other' });
  assert.deepEqual(validateReport({ commentId: '7', reason: 'spam' }).value, { commentId: 7, reason: 'spam' });
  assert.equal(validateReport({}).ok, false);
  assert.equal(validateReport({ postId: 1, commentId: 2 }).ok, false);
  assert.equal(validateReport({ postId: 1, reason: 'boring' }).field, 'reason');
  assert.equal(validateReport({ commentId: 'abc' }).field, 'commentId');
});

test('parseBoardListQuery: scope, category code, search ≤50, cursor', () => {
  const q = (s) => parseBoardListQuery(new URLSearchParams(s));
  assert.deepEqual(q('').value, { scope: 'all', category: null, q: null, before: null });
  assert.deepEqual(q('scope=mine&cat=meetup&q=%20스터디%20&before=9').value, { scope: 'mine', category: 'meetup', q: '스터디', before: { id: 9 } });
  assert.equal(q('scope=waiting').ok, false);
  assert.equal(q('cat=주거').ok, false);
  assert.equal(q('q=' + 'a'.repeat(51)).ok, false);
  assert.equal(q('before=-1').ok, false);
  assert.equal(q('q=%20%20').value.q, null);
});

test('who may see, manage, moderate and report', () => {
  const post = { id: 1, author_id: 1, hidden_at: null };
  const hidden = { id: 2, author_id: 1, hidden_at: new Date() };
  assert.equal(canSee(null, post), true, 'readable without login');
  assert.equal(canSee(null, hidden), false);
  assert.equal(canSee(other, hidden), false);
  assert.equal(canSee(student, hidden), true, 'author still sees it');
  assert.equal(canSee(helper, hidden), true);
  assert.equal(canSee(staff, hidden), true);
  assert.equal(canSee(student, null), false);

  assert.equal(canManage(student, post), true);
  assert.equal(canManage(other, post), false);
  assert.equal(canManage(staff, post), false, 'moderators hide, they do not edit');
  assert.equal(canManage(student, { author_id: null }), false, 'withdrawn author');

  assert.equal(canModerate(student), false);
  assert.equal(canModerate(helper), true);
  assert.equal(canModerate(staff), true);
  assert.equal(canModerate(null), false);

  assert.equal(canReport(other, post), true);
  assert.equal(canReport(student, post), false, 'not your own');
  assert.equal(canReport(null, post), false);
});

test('postView: anonymous, no author id, report details for moderators only', () => {
  const row = {
    id: '5', author_id: 1, title: 'T', body: '  여러 줄\n\n본문  ' + 'x'.repeat(100), category: 'life', created_at: '2026-12-08T01:00:00Z',
    edited_at: null, hidden_at: null, hidden_by: null, comment_count: '2', like_count: 3, liked_by_me: true, report_count: 1, reported_by_me: false,
  };
  const v = postView(row, student);
  assert.equal(v.id, 5);
  assert.equal(v.author, 'student');
  assert.equal(v.mine, true);
  assert.equal(v.commentCount, 2);
  assert.equal(v.likeCount, 3);
  assert.equal(v.body, undefined);
  assert.ok(v.preview.startsWith('여러 줄 본문'), v.preview);
  assert.ok(v.preview.endsWith('…'));
  assert.equal(Array.from(v.preview).length, BOARD_LIMITS.preview + 1);
  assert.equal('reportCount' in v, false);
  assert.ok(!JSON.stringify(v).includes('author_id'));

  const d = postView(row, staff, { withBody: true });
  assert.equal(d.body, row.body);
  assert.equal(d.likedByMe, true);
  assert.equal(d.reportCount, 1);
  assert.equal(d.mine, false);
});

test('authorNumbers + commentView: 글쓴이, 유학생1, 유학생2 in order of first comment', () => {
  const post = { id: 1, author_id: 10 };
  const comments = [
    { id: 4, author_id: 20 }, { id: 5, author_id: 10 }, { id: 6, author_id: 30, hidden_at: new Date() },
    { id: 7, author_id: 20 }, { id: 8, author_id: null }, { id: 9, author_id: 40 },
  ];
  const n = authorNumbers(post, comments);
  assert.deepEqual([...n], [[20, 1], [30, 2], [40, 3]]);
  const view = (c, u) => commentView({ body: 'b', created_at: '2026-12-08T00:00:00Z', ...c }, u, post, n);
  assert.deepEqual(view(comments[0], null).author, { kind: 'student', no: 1 });
  assert.deepEqual(view(comments[1], null).author, { kind: 'op' });
  assert.deepEqual(view(comments[4], null).author, { kind: 'gone' });
  assert.deepEqual(view(comments[5], null).author, { kind: 'student', no: 3 });
  assert.equal(view(comments[3], { id: 20, role: 'student' }).mine, true);
  assert.equal(view(comments[2], helper).hidden, true);
  assert.equal(view(comments[2], helper).reportCount, 0);
  assert.equal('reportCount' in view(comments[2], student), false);
});

test('commentView: the stored author_no wins over computed numbers and survives withdrawal', () => {
  const post = { id: 1, author_id: null };
  const view = (c) => commentView({ id: 1, body: 'b', created_at: '2026-12-08T00:00:00Z', ...c }, null, post, new Map([[20, 9]])).author;
  assert.deepEqual(view({ author_id: 20, author_no: 2 }), { kind: 'student', no: 2 });
  assert.deepEqual(view({ author_id: null, author_no: 3 }), { kind: 'student', no: 3 });
  assert.deepEqual(view({ author_id: null, author_no: 0 }), { kind: 'op' });
  assert.deepEqual(view({ author_id: 20, author_no: '4' }), { kind: 'student', no: 4 }, 'pg may return text');
  assert.deepEqual(view({ author_id: 20, author_no: null }), { kind: 'student', no: 9 }, 'older rows: computed');
  assert.deepEqual(view({ author_id: null }), { kind: 'gone' });
});

test('canDelete: author only, and not while hidden', () => {
  const me = { id: 5, role: 'student' };
  assert.equal(canDelete(me, { author_id: 5, hidden_at: null }), true);
  assert.equal(canDelete(me, { author_id: 5, hidden_at: new Date() }), false);
  assert.equal(canDelete(me, { author_id: 6, hidden_at: null }), false);
  assert.equal(canDelete(helper, { author_id: 6, hidden_at: null }), false);
  assert.equal(canDelete(null, { author_id: 5 }), false);
});
