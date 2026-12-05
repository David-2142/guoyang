// Q&A rules: input checks, status, permissions, response shape. specs/004-qna-community
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answerView, canAnswer, canEditAnswer, canManage, canView, decodeCursor, encodeCursor, likePattern,
  parseId, parseListQuery, questionStatus, questionView, validateAnswer, validateAnswerEdit,
  validateQuestion, validateQuestionPatch,
} from '../lib/community-rules.js';

const CATS = ['주거', '체류'];
const RID = '0b7f3c1e-8a2d-4e5f-9a10-1234567890ab';
const ok = { requestId: RID, title: '세탁실 시간', body: '몇 시까지인가요?', category: '주거', isPublic: true };

test('validateQuestion: lengths, category, visibility and request id', () => {
  const r = validateQuestion({ ...ok, title: '  세탁실 시간  ' }, CATS);
  assert.ok(r.ok);
  assert.equal(r.value.title, '세탁실 시간');
  assert.equal(validateQuestion({ ...ok, title: 'ㄱ'.repeat(100) }, CATS).ok, true);
  const cases = [
    [{ title: '' }, 'title'], [{ title: '   ' }, 'title'], [{ title: 'ㄱ'.repeat(101) }, 'title'], [{ title: 5 }, 'title'],
    [{ body: '' }, 'body'], [{ body: 'x'.repeat(2001) }, 'body'],
    [{ category: '없는것' }, 'category'], [{ category: undefined }, 'category'],
    [{ isPublic: 'true' }, 'isPublic'], [{ requestId: 'abc' }, 'requestId'],
  ];
  for (const [patch, field] of cases) {
    const v = validateQuestion({ ...ok, ...patch }, CATS);
    assert.equal(v.ok, false, JSON.stringify(patch));
    assert.equal(v.field, field, JSON.stringify(patch));
  }
  // emoji count as one character, like the database's char_length
  assert.ok(validateQuestion({ ...ok, title: '😀'.repeat(100) }, CATS).ok);
  // NUL bytes are dropped
  assert.equal(validateQuestion({ ...ok, body: 'a\u0000b' }, CATS).value.body, 'ab');
});

test('validateAnswer, validateAnswerEdit and validateQuestionPatch', () => {
  assert.deepEqual(validateAnswer({ requestId: RID, questionId: 12, body: ' 답 ' }).value, { requestId: RID, questionId: 12, body: '답' });
  assert.equal(validateAnswer({ requestId: RID, questionId: '12', body: '답' }).value.questionId, 12);
  assert.equal(validateAnswer({ requestId: RID, questionId: 0, body: '답' }).field, 'questionId');
  assert.equal(validateAnswer({ requestId: RID, questionId: 1, body: 'x'.repeat(3001) }).field, 'body');
  assert.ok(validateAnswerEdit({ body: 'x'.repeat(3000) }).ok);
  assert.deepEqual(validateQuestionPatch({ solved: true }).value, { solved: true });
  assert.deepEqual(validateQuestionPatch({ isPublic: false, solved: false }).value, { solved: false, isPublic: false });
  assert.equal(validateQuestionPatch({}).ok, false);
  assert.equal(validateQuestionPatch({ solved: 'yes' }).ok, false);
});

test('parseId accepts only positive integers', () => {
  assert.equal(parseId('12'), 12);
  assert.equal(parseId(7), 7);
  for (const bad of ['0', '-1', '1.5', '01', 'abc', '', null, undefined, '99999999999999999']) assert.equal(parseId(bad), null, String(bad));
});

test('parseListQuery: scope, category, search and cursor', () => {
  const p = (s) => parseListQuery(new URLSearchParams(s), CATS);
  assert.deepEqual(p('').value, { scope: 'public', category: null, q: null, before: null });
  assert.deepEqual(p('scope=mine&cat=주거&q=%20세탁%20').value, { scope: 'mine', category: '주거', q: '세탁', before: null });
  assert.equal(p('scope=all').ok, false);
  assert.equal(p('cat=없음').ok, false);
  assert.equal(p('q=' + 'x'.repeat(51)).ok, false);
  assert.equal(p('q=%20%20').value.q, null);
  const cur = encodeCursor({ created_at: new Date('2026-12-05T09:00:00Z'), id: 12 });
  assert.equal(cur, '12');
  assert.deepEqual(decodeCursor(cur), { id: 12 });
  assert.equal(p('before=' + cur).value.before.id, 12);
  assert.equal(decodeCursor('0'), null);
  assert.equal(p('before=garbage').ok, false);
});

test('likePattern escapes wildcard characters', () => {
  assert.equal(likePattern('세탁'), '%세탁%');
  assert.equal(likePattern('100%_\\'), '%100\\%\\_\\\\%');
});

test('questionStatus: solved > answered > waiting', () => {
  assert.equal(questionStatus({ solved: false, answer_count: 0 }), 'waiting');
  assert.equal(questionStatus({ solved: false, answer_count: '2' }), 'answered');
  assert.equal(questionStatus({ solved: true, answer_count: 0 }), 'solved');
});

test('permission table (data-model.md)', () => {
  const author = { id: 1, role: 'student' };
  const other = { id: 2, role: 'student' };
  const helper = { id: 3, role: 'helper' };
  const staff = { id: 4, role: 'staff' };
  const pub = { id: 10, author_id: 1, is_public: true };
  const priv = { id: 11, author_id: 1, is_public: false };
  const orphan = { id: 12, author_id: null, is_public: true };

  for (const u of [null, author, other, helper, staff]) assert.ok(canView(u, pub));
  assert.deepEqual([null, author, other, helper, staff].map((u) => canView(u, priv)), [false, true, false, true, true]);
  assert.ok(!canView(other, null));

  assert.deepEqual([null, author, other, helper, staff].map((u) => canManage(u, priv)), [false, true, false, false, false]);
  assert.ok(!canManage({ id: null, role: 'student' }, orphan), 'a deleted author matches nobody');

  assert.deepEqual([null, author, other, helper, staff].map((u) => canAnswer(u)), [false, false, false, true, true]);

  const ans = { id: 5, author_id: 3, author_role: 'helper' };
  assert.ok(canEditAnswer(helper, ans));
  assert.ok(!canEditAnswer(staff, ans));
  assert.ok(!canEditAnswer({ id: 3, role: 'student' }, ans), 'helper role removed → cannot edit');
});

test('views never expose author ids or emails (FR-021, SC-004)', () => {
  const q = { id: '10', author_id: 1, title: 't', body: 'b', category: '주거', is_public: false, solved: false, created_at: '2026-12-05T00:00:00Z', answer_count: '1' };
  const v = questionView(q, { id: 1, role: 'student' }, { withBody: true });
  assert.deepEqual(v, { id: 10, title: 't', category: '주거', status: 'answered', isPublic: false, createdAt: '2026-12-05T00:00:00.000Z', answerCount: 1, author: 'student', mine: true, body: 'b' });
  assert.equal(questionView(q, null).mine, false);
  assert.ok(!('body' in questionView(q, null)));
  const a = answerView({ id: 5, question_id: 10, author_id: 3, author_role: 'staff', body: 'x', created_at: new Date(0), edited_at: null, helpful_count: '2', helped_by_me: true }, null);
  assert.deepEqual(a, { id: 5, body: 'x', authorRole: 'staff', createdAt: '1970-01-01T00:00:00.000Z', edited: false, helpfulCount: 2, helpedByMe: true, mine: false });
  for (const key of ['author_id', 'authorId', 'email', 'question_id']) {
    assert.ok(!(key in v) && !(key in a), key);
  }
});
