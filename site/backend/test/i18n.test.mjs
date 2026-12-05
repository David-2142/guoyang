// 화면 언어: 첫 언어 결정(lang-pick.js)과 중국어 화면 문구 누락 검사(i18n-zh.js). specs/003
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { initialLang, htmlLang, LANGS } from '../../frontend/js/lang-pick.js';
import { ZH_UI } from '../../frontend/js/i18n-zh.js';

test('initialLang: saved choice first, then a Chinese browser, otherwise Korean', () => {
  assert.deepEqual(LANGS, ['ko', 'en', 'zh']);
  assert.equal(initialLang('en', ['zh-CN']), 'en');
  assert.equal(initialLang('ko', ['zh-CN']), 'ko');
  assert.equal(initialLang(null, ['zh-CN']), 'zh');
  assert.equal(initialLang(null, ['zh-TW']), 'zh');
  assert.equal(initialLang(null, ['zh-HK', 'en']), 'zh');
  assert.equal(initialLang(null, ['en-US', 'zh-CN']), 'zh');
  assert.equal(initialLang(null, ['zh']), 'zh');
  assert.equal(initialLang(null, ['en-US']), 'ko');
  assert.equal(initialLang('xx', ['ja']), 'ko');
  assert.equal(initialLang('', []), 'ko');
  assert.equal(initialLang(undefined, undefined), 'ko');
});

test('htmlLang maps app languages to document language tags', () => {
  assert.equal(htmlLang('ko'), 'ko');
  assert.equal(htmlLang('en'), 'en');
  assert.equal(htmlLang('zh'), 'zh-CN');
});

// ----- 중국어 화면 문구 누락 검사 (SC-002) -----

const JS_DIR = new URL('../../frontend/js/', import.meta.url);
const HTML = readFileSync(new URL('../../frontend/index.html', import.meta.url), 'utf8');

function jsFiles(dir, rel = '') {
  const out = [];
  for (const e of readdirSync(new URL(rel, dir), { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...jsFiles(dir, `${rel}${e.name}/`));
    else if (e.name.endsWith('.js')) out.push(`${rel}${e.name}`);
  }
  return out;
}
// 운영자 화면과 사전 자체는 제외
const SKIP = new Set(['screens/admin.js', 'i18n-zh.js']);
const sources = jsFiles(JS_DIR).filter((f) => !SKIP.has(f)).map((f) => [f, readFileSync(new URL(f, JS_DIR), 'utf8')]);

const unq = (s) => s.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n');
const HANGUL = /[가-힣]/;

/** 한국어 화면 문구 목록: T('…', 의 첫 리터럴, data-en / data-en-ph 요소의 한국어, 상수 표의 ko 값 */
function koreanUiStrings() {
  const found = new Map(); // text -> where
  const add = (text, where) => { if (HANGUL.test(text) && !found.has(text)) found.set(text, where); };
  for (const [f, src] of sources) {
    for (const m of src.matchAll(/\bT\(\s*'((?:[^'\\]|\\.)*)'\s*,/g)) add(unq(m[1]), f);
    for (const m of src.matchAll(/\bT\(\s*"((?:[^"\\]|\\.)*)"\s*,/g)) add(unq(m[1]), f);
    // 상수 표: {ko: '…', subKo: '…'} 와 CARD 선택지 ['값', '영어'] 처럼 T 에 변수로 넘기는 한국어
    for (const m of src.matchAll(/\b(?:ko|subKo|labelKo|hintKo|ariaKo)\s*:\s*'((?:[^'\\]|\\.)*)'/g)) add(unq(m[1]), f);
  }
  for (const m of HTML.matchAll(/<([a-z0-9]+)\b[^>]*\bdata-en="[^"]*"[^>]*>([^<]*)</g)) add(m[2].trim().replace(/&amp;/g, '&'), 'index.html');
  for (const m of HTML.matchAll(/placeholder="([^"]*)"[^>]*data-en-ph=/g)) add(m[1], 'index.html');
  for (const m of HTML.matchAll(/data-en-ph="[^"]*"[^>]*placeholder="([^"]*)"/g)) add(m[1], 'index.html');
  return found;
}

test('every Korean UI string has a Chinese entry in ZH_UI (SC-002)', () => {
  const found = koreanUiStrings();
  assert.ok(found.size > 150, `collected only ${found.size} strings — the scanner is broken`);
  const missing = [...found].filter(([k]) => !(k in ZH_UI)).map(([k, f]) => `${f}: ${k}`);
  assert.deepEqual(missing, [], `ZH_UI is missing ${missing.length} strings`);
});

test('ZH_UI values are non-empty Chinese text and keep phone numbers', () => {
  for (const [ko, zh] of Object.entries(ZH_UI)) {
    assert.equal(typeof zh, 'string', ko);
    assert.ok(zh.trim(), `empty: ${ko}`);
    const nums = (s) => [...new Set(s.match(/\d{3,}/g) || [])].sort().join(',');
    assert.equal(nums(zh), nums(ko), `numbers changed: ${ko}`);
  }
});
