import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appContentFromSeed, TABLES } from '../lib/app-content.js';
import { isLocalUrl } from '../lib/db.js';

const readJson = (name) => JSON.parse(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
const app = readJson('app_data.json');
const slang = readJson('slang_words.json');

test('real seed files produce rows for every content table', () => {
  const content = appContentFromSeed(app, slang);
  for (const t of TABLES) {
    assert.ok(content[t.name].length > 0, t.name);
    for (const row of content[t.name]) assert.deepEqual(Object.keys(row).sort(), Object.keys(t.columns).sort(), t.name);
  }
  assert.equal(content.guides.length, app.guides.length);
  assert.equal(content.contacts.length, app.directory.length);
  assert.equal(content.slang_words.length, slang.length);
});

test('contacts keep null (unconfirmed) and move extra keys to details', () => {
  const { contacts } = appContentFromSeed(app, slang);
  const kangnam = contacts.find((c) => c.id === 'place.kangnam');
  assert.equal(kangnam.foreign_language_support, null);
  assert.equal(kangnam.details.postal_code, '16979');
  assert.equal('name_ko' in kangnam.details, false);
});

test('guides keep optional prep/steps lists in details; a mismatched pair is rejected', () => {
  const { guides } = appContentFromSeed(app, slang);
  const bank = guides.find((g) => g.id === 'daily.bank');
  assert.ok(bank.details.steps_ko.length > 0);
  assert.equal(bank.details.steps_ko.length, bank.details.steps_en.length);
  assert.equal(bank.details.prep_ko.length, bank.details.prep_en.length);
  // A guide without the optional lists gets empty details (every real guide now has them, so strip one).
  const bare = structuredClone(app);
  const other = bare.guides.find((x) => x.id !== 'daily.bank');
  for (const k of ['prep_ko', 'prep_en', 'steps_ko', 'steps_en']) delete other[k];
  assert.deepEqual(appContentFromSeed(bare, slang).guides.find((x) => x.id === other.id).details, {});

  const broken = structuredClone(app);
  const g = broken.guides.find((x) => x.id === 'daily.bank');
  g.steps_en = g.steps_en.slice(1);
  assert.throws(() => appContentFromSeed(broken, slang), /steps_ko\/steps_en/);
  delete g.steps_en;
  assert.throws(() => appContentFromSeed(broken, slang), /steps_ko\/steps_en/);
});

test('categories follow the app order and app_meta keeps document-level values', () => {
  const content = appContentFromSeed(app, slang);
  assert.equal(content.guide_categories[0].name_ko, '입국');
  assert.equal(content.guide_categories.at(-1).name_ko, '귀국');
  const keys = content.app_meta.map((m) => m.key);
  assert.ok(keys.includes('publication_rules_ko'));
  assert.ok(!keys.includes('guides'));
});

test('rejects a guide that cites an unknown source', () => {
  const bad = structuredClone(app);
  bad.guides[0].source_ids = ['nope'];
  assert.throws(() => appContentFromSeed(bad, slang), /unknown source nope/);
});

test('rejects duplicate guide ids', () => {
  const bad = structuredClone(app);
  bad.guides.push(bad.guides[0]);
  assert.throws(() => appContentFromSeed(bad, slang), /duplicate guide/);
});

// ===== 중국어 번역 파일 병합 (specs/003, contracts/translations-zh-file.md) =====

const emptyZh = () => ({ version: 1, categories: {}, guides: {}, contacts: {}, slang: {} });
const guideKo = (id) => app.guides.find((g) => g.id === id);

test('zh: without a translation file the result is the same as with an empty one (FR-016)', () => {
  assert.deepEqual(appContentFromSeed(app, slang), appContentFromSeed(app, slang, emptyZh()));
  assert.deepEqual(appContentFromSeed(app, slang, null), appContentFromSeed(app, slang, emptyZh()));
});

test('zh: guide, category, contact and slang translations land in the right rows', () => {
  const zh = emptyZh();
  zh.categories['체류'] = '居留';
  zh.guides['stay.registration'] = { title: '首次申请外国人登录', action: '先确认学校是否集体办理。个人办理时请在HiKorea和1345确认。', reviewed: false };
  const bank = guideKo('daily.bank');
  zh.guides['daily.bank'] = { title: '开银行账户', action: '在Shalom馆（샬롬관）办理。', prep: bank.prep_ko.map((_, i) => `准备物${i}`), steps: bank.steps_ko.map((s) => `步骤 ${(s.match(/\d[\d-]{2,}/g) || []).join(' ')}`), reviewed: true };
  zh.contacts['contact.immigration'] = { name: '外国人综合服务中心（외국인종합안내센터）', hours: '工作日 09:00–22:00', reviewed: true };
  zh.slang['갓생'] = { meaning: '勤奋、有计划的模范生活。', example: '这学期我要早上7点起床，好好生活。' };

  const c = appContentFromSeed(app, slang, zh);
  const reg = c.guides.find((g) => g.id === 'stay.registration');
  assert.equal(reg.details.title_zh, '首次申请外国人登录');
  assert.equal(reg.details.zh_reviewed, false);
  assert.equal('show_phrase_zh' in reg.details, false);
  const b = c.guides.find((g) => g.id === 'daily.bank');
  assert.equal(b.details.prep_zh.length, bank.prep_ko.length);
  assert.equal(b.details.steps_zh.length, bank.steps_ko.length);
  assert.equal(b.details.zh_reviewed, true);
  assert.equal(c.guide_categories.find((x) => x.name_ko === '체류').name_zh, '居留');
  assert.equal(c.guide_categories.find((x) => x.name_ko === '입국').name_zh, null);
  const imm = c.contacts.find((x) => x.id === 'contact.immigration');
  assert.equal(imm.details.name_zh, '外国人综合服务中心（외국인종합안내센터）');
  assert.equal(imm.details.hours_zh, '工作日 09:00–22:00');
  assert.equal(imm.details.zh_reviewed, true);
  const w = c.slang_words.find((x) => x.word === '갓생');
  assert.equal(w.meaning_zh, '勤奋、有计划的模范生活。');
  assert.equal(w.tip_zh, null);
  assert.equal(w.zh_reviewed, false);
  assert.equal(c.guides.find((g) => g.id === 'stay.extend').details.title_zh, undefined);
});

test('zh: rejects unknown ids, empty text, list length, numbers, urls, review rules and fixed fields', () => {
  const tryZh = (fill) => { const zh = emptyZh(); fill(zh); return () => appContentFromSeed(app, slang, zh); };
  assert.throws(tryZh((z) => { z.guides['nope.nope'] = { title: '无' }; }), /app_data: zh guides\.nope\.nope/);
  assert.throws(tryZh((z) => { z.categories['없는분류'] = '无'; }), /app_data: zh categories/);
  assert.throws(tryZh((z) => { z.slang['없는단어'] = { meaning: '无' }; }), /app_data: zh slang/);
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { title: '   ' }; }), /app_data: zh guides\.stay\.extend\.title/);
  const bank = guideKo('daily.bank');
  assert.throws(tryZh((z) => { z.guides['daily.bank'] = { prep: ['一'] }; }), new RegExp(`prep.*${bank.prep_ko.length}`));
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { prep: ['一'] }; }), /app_data: zh guides\.stay\.extend\.prep/);
  // 1345 → 1354: 번호가 바뀌면 거절 (FR-014, SC-005)
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { action: '请向1354咨询。' }; }), /numbers/);
  // 원문에 없는 수치 추가도 거절
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { title: '延长滞留期限（120天内）', action: '请向1345咨询。' }; }), /numbers/);
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { action: '请向1345咨询 https://example.com' }; }), /url/);
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { title: '延长滞留期限', reviewed: true }; }), /reviewed/);
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { title: '延长滞留期限', reviewed: 'yes' }; }), /reviewed/);
  assert.throws(tryZh((z) => { z.contacts['contact.immigration'] = { phone: '1345' }; }), /phone/);
  assert.throws(tryZh((z) => { z.contacts['place.kangnam'] = { address_ko: '京畿道' }; }), /address_ko/);
  // 원본에 없는 연락처 필드 (contact.police 에는 hours 가 없다)
  assert.throws(tryZh((z) => { z.contacts['contact.police'] = { hours: '全天' }; }), /contacts\.contact\.police\.hours/);
  assert.throws(tryZh((z) => { z.guides['stay.extend'] = { summary: '无' }; }), /summary/);
  assert.throws(() => appContentFromSeed(app, slang, { ...emptyZh(), version: 2 }), /version/);
});

test('zh: show_phrase blanks must match the Korean blanks by name and count', () => {
  const tryPhrase = (id, text) => { const zh = emptyZh(); zh.guides[id] = { show_phrase: text }; return () => appContentFromSeed(app, slang, zh); };
  assert.match(guideKo('price.ask').show_phrase_ko, /\[금액\].*\[금액\]/);
  assert.doesNotThrow(tryPhrase('price.ask', '菜单上写的是[金额]韩元，却付了[金额]韩元。请告诉我差额的原因并给我分项收据。'));
  assert.throws(tryPhrase('price.ask', '菜单上写的是[金额]韩元。请给我分项收据。'), /blanks/);
  assert.throws(tryPhrase('price.ask', '菜单上写的是[金额]韩元，却付了[价钱]韩元。'), /blanks/);
  assert.doesNotThrow(tryPhrase('stay.lost', '我在[地点]丢了[护照/外国人登录证]。我想报失。'));
});

test('isLocalUrl tells the local DB from Neon', () => {
  assert.equal(isLocalUrl('postgresql://postgres:postgres@127.0.0.1:54320/student_helper'), true);
  assert.equal(isLocalUrl('postgresql://u:p@localhost/db'), true);
  assert.equal(isLocalUrl('postgresql://u:p@ep-x.ap-southeast-1.aws.neon.tech/db?sslmode=require'), false);
  assert.equal(isLocalUrl(''), false);
});
