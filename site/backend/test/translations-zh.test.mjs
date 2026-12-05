// 실제 중국어 번역 파일 검사: seed 검증 통과, 용어집 일관성(SC-004), 공개 전 번역 범위(SC-001). specs/003
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appContentFromSeed } from '../lib/app-content.js';

const readJson = (name) => JSON.parse(readFileSync(new URL(`../db/${name}`, import.meta.url), 'utf8'));
const app = readJson('app_data.json');
const slang = readJson('slang_words.json');
const zh = readJson('translations_zh.json');
const glossary = readJson('glossary_zh.json');

test('the real translation file passes seed validation', () => {
  assert.doesNotThrow(() => appContentFromSeed(app, slang, zh));
});

test('glossary entries are well formed', () => {
  for (const g of glossary) {
    assert.ok(typeof g.ko === 'string' && g.ko.trim(), JSON.stringify(g));
    assert.ok(typeof g.zh === 'string' && g.zh.trim(), JSON.stringify(g));
    assert.equal(typeof g.keep_original, 'boolean', g.ko);
    if (g.keep_original) assert.equal(g.zh, g.ko, `${g.ko}: keep_original means the same text`);
  }
});

/** [위치, 한국어 원문, 중국어 번역] — 번역이 있는 필드만 */
function pairs() {
  const out = [];
  const guides = new Map(app.guides.map((g) => [g.id, g]));
  for (const [id, t] of Object.entries(zh.guides)) {
    const g = guides.get(id);
    for (const [f, src] of [['title', 'title_ko'], ['action', 'action_ko'], ['show_phrase', 'show_phrase_ko']]) {
      if (t[f]) out.push([`guides.${id}.${f}`, g[src], t[f]]);
    }
    for (const f of ['prep', 'steps']) (t[f] || []).forEach((s, i) => out.push([`guides.${id}.${f}[${i}]`, g[`${f}_ko`][i], s]));
  }
  const contacts = new Map(app.directory.map((c) => [c.id, c]));
  const CF = { name: 'name_ko', service: 'service_ko', hours: 'hours', hours_as_listed: 'hours_as_listed', location_detail: 'location_detail', detail: 'detail_ko', foreign_language_support: 'foreign_language_support' };
  for (const [id, t] of Object.entries(zh.contacts)) {
    for (const [f, src] of Object.entries(CF)) if (t[f]) out.push([`contacts.${id}.${f}`, contacts.get(id)[src], t[f]]);
  }
  for (const [ko, t] of Object.entries(zh.categories)) out.push([`categories.${ko}`, ko, t]);
  return out;
}

test('glossary terms are translated the same way everywhere (SC-004)', () => {
  const bad = [];
  for (const [where, ko, text] of pairs()) {
    for (const g of glossary) {
      if (ko.includes(g.ko) && !text.includes(g.zh)) bad.push(`${where}: "${g.ko}" → expected "${g.zh}"`);
    }
  }
  assert.deepEqual(bad, []);
});

// 공개 직전 검사: ZH_COVERAGE=1 npm test (또는 npm run test:release)
test('every guide, contact and category has Chinese (SC-001)', { skip: process.env.ZH_COVERAGE !== '1' }, () => {
  const missing = [
    ...app.guides.filter((g) => !zh.guides[g.id]?.title || !zh.guides[g.id]?.action).map((g) => `guide ${g.id}`),
    ...app.guides.filter((g) => g.show_phrase_ko && !zh.guides[g.id]?.show_phrase).map((g) => `show_phrase ${g.id}`),
    ...app.directory.filter((c) => !zh.contacts[c.id]?.name).map((c) => `contact ${c.id}`),
    ...Object.keys(app.category_labels_en).filter((c) => !zh.categories[c]).map((c) => `category ${c}`),
  ];
  assert.deepEqual(missing, []);
});
