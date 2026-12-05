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

test('isLocalUrl tells the local DB from Neon', () => {
  assert.equal(isLocalUrl('postgresql://postgres:postgres@127.0.0.1:54320/student_helper'), true);
  assert.equal(isLocalUrl('postgresql://u:p@localhost/db'), true);
  assert.equal(isLocalUrl('postgresql://u:p@ep-x.ap-southeast-1.aws.neon.tech/db?sslmode=require'), false);
  assert.equal(isLocalUrl(''), false);
});
