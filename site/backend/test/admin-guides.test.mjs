// 관리자 가이드 추가·수정·삭제 (guide-edits.js, /api/admin?op=guide-*) and the merge in GET /api/content.
// specs/007-admin
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAdminHandlers } from '../lib/admin-handlers.js';
import { createCommunityHandlers } from '../lib/community-handlers.js';
import { createHandlers } from '../lib/handlers.js';
import { adminGuideList, applyGuideEdits, isCustomId, newGuideId, validateGuide } from '../lib/guide-edits.js';
import { content, createFakeMailer, createFakeSql, createMemoryStore, fakeGuideEdits } from './fakes.mjs';

const BASE = 'https://app.test';
const SECRET = 's'.repeat(40);
const SEED = content.guides.map(({ sort_order, details, ...g }) => ({ ...details, ...g }));
const CTX = { categories: content.guide_categories.map((c) => c.name_ko), sourceIds: new Set(content.info_sources.map((s) => s.id)) };
const SRC = content.info_sources[0].id;

const newGuide = (over = {}) => ({
  category: '일상', title_ko: '자전거 등록하기', title_en: 'Register your bike',
  action_ko: '학교 자전거 보관소를 쓰려면 학생지원팀에 등록해요.', action_en: 'Register at Student Support to use the campus bike racks.',
  show_phrase_ko: '[이름/학번] 자전거를 등록하고 싶어요.', show_phrase_en: 'I want to register my bike.',
  scope: 'kangnam_yongin', reviewed_on: '2026-12-11', source_ids: [SRC],
  prep_ko: ['학생증', ''], prep_en: ['Student ID'], steps_ko: [], steps_en: [], ...over,
});

test('validateGuide: required fields, pairs of lists, known categories and sources', () => {
  const ok = validateGuide(newGuide(), CTX);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.value.prep_ko, ['학생증'], 'empty lines are dropped');
  assert.equal('steps_ko' in ok.value, false, 'empty lists are left out');
  assert.equal(validateGuide(newGuide({ category: '없는분류' }), CTX).field, 'category');
  assert.equal(validateGuide(newGuide({ title_en: '  ' }), CTX).field, 'title_en');
  assert.equal(validateGuide(newGuide({ show_phrase_en: '' }), CTX).field, 'show_phrase_en', 'phrase needs both languages');
  assert.equal(validateGuide(newGuide({ show_phrase_ko: '', show_phrase_en: '' }), CTX).ok, true, 'or neither');
  assert.equal(validateGuide(newGuide({ scope: 'world' }), CTX).field, 'scope');
  assert.equal(validateGuide(newGuide({ reviewed_on: '2026-02-30' }), CTX).field, 'reviewed_on');
  assert.equal(validateGuide(newGuide({ source_ids: ['nope'] }), CTX).field, 'source_ids');
  assert.equal(validateGuide(newGuide({ source_ids: [SRC, SRC] }), CTX).field, 'source_ids');
  assert.equal(validateGuide(newGuide({ source_ids: [] }), CTX).ok, true, 'a guide may have no source yet');
  assert.equal(validateGuide(newGuide({ steps_ko: ['하나', '둘'], steps_en: ['one'] }), CTX).field, 'steps_en', 'lines must pair up');
  assert.equal(validateGuide(null, CTX).field, 'category');
  // every seed guide passes unchanged (so editing one and saving works)
  for (const g of SEED) assert.equal(validateGuide(g, CTX).ok, true, g.id);
  assert.ok(isCustomId(newGuideId(new Date('2026-12-11T00:00:00Z'), () => 0.5)));
  assert.equal(isCustomId(SEED[0].id), false);
});

test('applyGuideEdits: change, delete, add; changed guides lose their Chinese fields', () => {
  const [a, b] = SEED;
  assert.ok(a.title_zh, 'seed has Chinese');
  const edits = [
    { id: a.id, deleted: false, guide: { ...newGuide(), title_ko: '바꾼 제목' } },
    { id: b.id, deleted: true, guide: null },
    { id: 'custom.abcd1234', deleted: false, guide: newGuide() },
  ];
  const out = applyGuideEdits(SEED, edits);
  assert.equal(out.length, SEED.length);
  assert.equal(out[0].id, a.id);
  assert.equal(out[0].title_ko, '바꾼 제목');
  assert.equal(out[0].title_zh, undefined);
  assert.equal(out.some((g) => g.id === b.id), false);
  assert.equal(out.at(-1).id, 'custom.abcd1234');
  const admin = adminGuideList(SEED, edits);
  assert.equal(admin.length, SEED.length + 1, 'deleted ones stay in the admin list');
  assert.deepEqual([admin[0].status, admin[1].status, admin[2].status, admin.at(-1).status], ['edited', 'deleted', 'seed', 'added']);
});

function setup() {
  let clock = new Date('2026-12-11T03:00:00Z');
  const now = () => new Date(clock);
  const store = createMemoryStore();
  const mailer = createFakeMailer();
  const env = { AUTH_SECRET: SECRET };
  const account = createCommunityHandlers({ getStore: () => store, getMailer: () => mailer, env, now });
  const { admin } = createAdminHandlers({ getStore: () => store, env, now });
  return { admin, account, store, mailer, advance: (ms) => { clock = new Date(clock.getTime() + ms); } };
}
async function call(fn, method, path, { body, cookie } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  const res = await fn(new Request(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null, text };
}
async function login(ctx, email, role) {
  await call(ctx.account.authCode, 'POST', '/api/auth-code', { body: { email } });
  const v = await ctx.account.authVerify(new Request(BASE + '/api/auth-verify', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, code: ctx.mailer.sent.at(-1).code, password: 'pass1234' }),
  }));
  ctx.advance(61_000);
  ctx.store.db.users.at(-1).role = role;
  return { cookie: v.headers.get('set-cookie').split(';')[0] };
}

test('admin guide API: add, edit, delete, revert; staff and admin only', async () => {
  const ctx = setup();
  const helper = await login(ctx, 'h@kangnam.ac.kr', 'helper');
  const staff = await login(ctx, 'staff@kangnam.ac.kr', 'staff');
  assert.equal((await call(ctx.admin, 'GET', '/api/admin?op=guides', { cookie: helper.cookie })).status, 403);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-save', { cookie: helper.cookie, body: { guide: newGuide() } })).status, 403);

  const list = await call(ctx.admin, 'GET', '/api/admin?op=guides', { cookie: staff.cookie });
  assert.equal(list.status, 200);
  assert.equal(list.body.items.length, SEED.length);
  assert.ok(list.body.items.every((g) => g.status === 'seed'));
  assert.ok(list.body.categories.includes('일상'));
  assert.ok(list.body.sources.length > 50);
  assert.deepEqual(list.body.scopes, ['south_korea', 'kangnam_yongin']);

  // add
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { guide: newGuide({ category: 'x' }) } })).body.error.field, 'category');
  const added = await call(ctx.admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { guide: newGuide() } });
  assert.equal(added.status, 200, added.text);
  assert.ok(isCustomId(added.body.id));
  // edit the added guide, and a seed guide
  const seedId = SEED[0].id;
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { id: added.body.id, guide: newGuide({ title_ko: '자전거 등록 (수정)' }) } })).status, 200);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { id: seedId, guide: { ...SEED[0], title_ko: '서류 챙기기 (수정)' } } })).status, 200);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-save', { cookie: staff.cookie, body: { id: 'custom.zzzz9999', guide: newGuide() } })).status, 404, 'cannot invent an id');
  // delete a seed guide (marked) and the added guide (gone)
  const delId = SEED[1].id;
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-delete', { cookie: staff.cookie, body: { id: delId } })).status, 200);
  let items = (await call(ctx.admin, 'GET', '/api/admin?op=guides', { cookie: staff.cookie })).body.items;
  const st = (id) => items.find((g) => g.id === id)?.status;
  assert.deepEqual([st(seedId), st(delId), st(added.body.id)], ['edited', 'deleted', 'added']);
  assert.equal(items.find((g) => g.id === added.body.id).title_ko, '자전거 등록 (수정)');
  assert.equal(items.find((g) => g.id === seedId).title_zh, undefined);

  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-delete', { cookie: staff.cookie, body: { id: added.body.id } })).status, 200);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-delete', { cookie: staff.cookie, body: { id: added.body.id } })).status, 404);
  // revert both seed guides
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-revert', { cookie: staff.cookie, body: { id: seedId } })).status, 200);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-revert', { cookie: staff.cookie, body: { id: delId } })).status, 200);
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-revert', { cookie: staff.cookie, body: { id: delId } })).body.error.code, 'guide_unchanged');
  assert.equal((await call(ctx.admin, 'POST', '/api/admin?op=guide-revert', { cookie: staff.cookie, body: { id: added.body.id } })).status, 404);
  items = (await call(ctx.admin, 'GET', '/api/admin?op=guides', { cookie: staff.cookie })).body.items;
  assert.equal(items.length, SEED.length);
  assert.ok(items.every((g) => g.status === 'seed'));
  assert.equal(items[0].title_zh, SEED[0].title_zh, 'Chinese is back after revert');
  assert.deepEqual(ctx.store.db.guideEdits, []);
});

test('GET /api/content shows the edits to students', async () => {
  const db = createFakeSql();
  const h = createHandlers({ getSql: () => db.sql, fetch: async () => { throw new Error('no'); }, env: {} });
  fakeGuideEdits.push(
    { id: SEED[0].id, deleted: true, guide: null },
    { id: 'custom.test0001', deleted: false, guide: validateGuide(newGuide(), CTX).value },
  );
  try {
    const res = await h.content();
    assert.equal(res.status, 200);
    assert.match(res.headers.get('cache-control'), /s-maxage=60/);
    const body = await res.json();
    assert.equal(body.guides.some((g) => g.id === SEED[0].id), false);
    assert.equal(body.guides.at(-1).id, 'custom.test0001');
    assert.equal(body.guides.at(-1).title_ko, '자전거 등록하기');
    assert.equal(body.guides.length, SEED.length);
  } finally {
    fakeGuideEdits.length = 0;
  }
});
