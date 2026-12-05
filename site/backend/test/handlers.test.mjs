import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers, MAX_IMAGE_CHARS } from '../lib/handlers.js';
import { LIMITS, codeScope } from '../lib/access.js';
import { TINY_IMAGE, createFakeOpenAI, createFakeSql, gimbapSingle, post } from './fakes.mjs';

const CODE = 'EVAL-TEST';
const NOW = new Date('2026-12-03T03:00:00Z'); // 12:00 KST

function setup({ ai = { content: gimbapSingle }, env = {}, db = {} } = {}) {
  const fake = createFakeSql(db);
  const openai = createFakeOpenAI(ai);
  const h = createHandlers({
    getSql: () => fake.sql,
    fetch: openai.fetch,
    env: { ACCESS_CODES: `${CODE},OTHER`, OPENAI_API_KEY: 'sk-test', ...env },
    now: () => NOW,
  });
  return { h, fake, openai };
}

const body = async (res) => res.json();

test('recognize: success returns the normalized result and usage', async () => {
  const { h, openai } = setup();
  const res = await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(res.status, 200);
  const b = await body(res);
  assert.deepEqual(b.result, { kind: 'single', candidates: [{ itemId: 'gimbap', confidence: 0.92 }], brand: null });
  assert.deepEqual(b.usage, { used: 1, limit: 50, resetsAt: '2026-12-03T15:00:00.000Z' });
  assert.equal(openai.calls.length, 1);
  assert.ok(openai.calls[0].body.messages[0].content.includes('samgyeopsal'));
  assert.ok(openai.calls[0].body.messages[0].content.includes('jeyuk_ssambap'));
});

test('recognize: missing or wrong code → 401 and OpenAI is never called (SC-004)', async () => {
  const { h, openai, fake } = setup();
  for (const code of [undefined, '', 'eval-test', 'nope']) {
    const res = await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, code));
    assert.equal(res.status, 401);
    assert.equal((await body(res)).error.code, 'invalid_code');
  }
  assert.equal(openai.calls.length, 0);
  assert.equal(fake.usage.size, 0);
});

test('recognize: input validation (400 / 413)', async () => {
  const { h, openai } = setup();
  const cases = [
    [post('/api/recognize', 'not json', CODE), 400],
    [post('/api/recognize', [1, 2], CODE), 400],
    [post('/api/recognize', {}, CODE), 400],
    [post('/api/recognize', { image: 'data:image/jpeg;base64,QUJD' }, CODE), 400],
    [post('/api/recognize', { image: 'A'.repeat(MAX_IMAGE_CHARS + 1) }, CODE), 413],
  ];
  for (const [req, status] of cases) assert.equal((await h.recognize(req)).status, status);
  assert.equal(openai.calls.length, 0);
});

test('recognize: per-code daily limit → 429 limit_code with reset time (SC-005)', async () => {
  const { h, fake, openai } = setup();
  fake.usage.set(`2026-12-03|${codeScope(CODE)}|recognize`, LIMITS.recognize.code);
  const res = await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(res.status, 429);
  const b = await body(res);
  assert.equal(b.error.code, 'limit_code');
  assert.equal(b.error.resetsAt, '2026-12-03T15:00:00.000Z');
  assert.equal(openai.calls.length, 0);
  // Another code still works.
  assert.equal((await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, 'OTHER'))).status, 200);
});

test('recognize: global daily limit → 429 limit_global and the code count is given back', async () => {
  const { h, fake, openai } = setup();
  fake.usage.set('2026-12-03|all|recognize', LIMITS.recognize.all);
  const res = await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(res.status, 429);
  assert.equal((await body(res)).error.code, 'limit_global');
  assert.equal(fake.usage.get(`2026-12-03|${codeScope(CODE)}|recognize`), 0);
  assert.equal(openai.calls.length, 0);
});

test('recognize: usage counts per KST day', async () => {
  const { h, fake } = setup();
  await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(fake.usage.get(`2026-12-03|${codeScope(CODE)}|recognize`), 1);
  assert.equal(fake.usage.get('2026-12-03|all|recognize'), 1);
});

test('recognize: upstream timeout → 504, upstream error → 502, and no secrets in the body', async () => {
  let { h } = setup({ ai: { status: 500 } });
  let res = await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(res.status, 502);
  const text = await res.text();
  assert.ok(!text.includes('sk-test'));

  ({ h } = setup({ ai: { content: 'garbage' } }));
  assert.equal((await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE))).status, 502);

  ({ h } = setup({ ai: { throws: Object.assign(new Error('t'), { name: 'TimeoutError' }) } }));
  res = await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(res.status, 504);
  assert.equal((await body(res)).error.code, 'upstream_timeout');
});

test('recognize: misconfigured server and DB failure → 503', async () => {
  let { h } = setup({ env: { OPENAI_API_KEY: '' } });
  assert.equal((await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE))).status, 503);
  ({ h } = setup({ env: { ACCESS_CODES: '' } }));
  assert.equal((await h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE))).status, 503);
  const s = setup({ db: { failing: true } });
  const res = await s.h.recognize(post('/api/recognize', { image: TINY_IMAGE }, CODE));
  assert.equal(res.status, 503);
  assert.equal((await body(res)).error.code, 'db_unavailable');
  assert.equal(s.openai.calls.length, 0);
});

test('items: official stats, nearby shops, reference range and sources', async () => {
  const { h } = setup();
  const res = await h.items();
  assert.equal(res.status, 200);
  const { items, sources, brands } = await body(res);
  assert.equal(items.length, 25);
  const n = items.find((i) => i.id === 'naengmyeon');
  assert.equal(n.nameKo, '냉면');
  assert.deepEqual(n.official, { gyeonggi: 10931, seoul: 12692, regionMin: 9714, regionMax: 12692, regionCount: 16 });
  assert.equal(n.local.length, 5);
  assert.equal(n.refMin, 7000); // cheapest nearby shop
  assert.equal(n.refMax, 10931); // 경기 average
  assert.equal(n.comparable, true);
  assert.deepEqual(n.reports, { count: 0 });
  const s = items.find((i) => i.id === 'sundubu_jjigae');
  assert.equal(s.official, null);
  assert.equal(s.comparable, false); // only one nearby shop
  assert.match(sources.official.url, /price\.go\.kr/);
  assert.equal(sources.local.asOf, '2026-09-30');
  // Franchise prices come with their brand source.
  const f = items.find((i) => i.id === 'fried_chicken');
  assert.deepEqual(f.brand, [{ brand: 'kyochon', menu: '후라이드한마리', size: '한마리', price: 21000 }]);
  assert.equal(f.franchise, true);
  assert.equal(f.comparable, false);
  assert.equal(brands.kyochon.priceType, 'recommended');
  assert.match(brands.kyochon.url, /^https:\/\/www\.kyochon\.com\//);
});

test('items: DB failure → 503 db_unavailable', async () => {
  const { h } = setup({ db: { failing: true } });
  assert.equal((await h.items()).status, 503);
});

test('reports: 3 reports reveal median/min/max (US2, FR-011)', async () => {
  const { h, fake } = setup();
  let last;
  for (const price of [4500, 5000, 6000]) {
    last = await h.reports(post('/api/reports', { itemId: 'jjamppong', priceKrw: price, shopName: '<b>중국집</b>' }, CODE));
    assert.equal(last.status, 201);
  }
  const b = await body(last);
  assert.deepEqual(b.reports, { count: 3, median: 5000, min: 4500, max: 6000 });
  assert.equal(b.usage.used, 3);
  assert.equal(fake.reports[0].code_hash, codeScope(CODE));
  assert.ok(!JSON.stringify(fake.reports).includes(CODE));

  const items = (await body(await h.items())).items;
  assert.deepEqual(items.find((i) => i.id === 'jjamppong').reports, { count: 3, median: 5000, min: 4500, max: 6000 });
});

test('reports: first two reports show only the count', async () => {
  const { h } = setup();
  const res = await h.reports(post('/api/reports', { itemId: 'gimbap', priceKrw: 4000 }, CODE));
  assert.deepEqual((await body(res)).reports, { count: 1 });
});

test('reports: validation, unknown item, code and limit', async () => {
  const { h, fake } = setup();
  assert.equal((await h.reports(post('/api/reports', { itemId: 'gimbap', priceKrw: 50 }, CODE))).status, 400);
  assert.equal((await h.reports(post('/api/reports', { itemId: 'pizza', priceKrw: 5000 }, CODE))).status, 400);
  assert.equal((await h.reports(post('/api/reports', { itemId: 'gimbap', priceKrw: 5000 }, 'bad'))).status, 401);
  fake.usage.set(`2026-12-03|${codeScope(CODE)}|report`, LIMITS.report.code);
  const res = await h.reports(post('/api/reports', { itemId: 'gimbap', priceKrw: 5000 }, CODE));
  assert.equal(res.status, 429);
  assert.equal(fake.reports.length, 0);
});

test('health reports configuration without revealing values', async () => {
  const { h } = setup();
  const b = await body(await h.health());
  assert.deepEqual(b, { ok: true, db: true, configured: true });
});

test('health says only "not configured" when the OpenAI key or codes are missing', async () => {
  const noKey = await body(await setup({ env: { OPENAI_API_KEY: '' } }).h.health());
  assert.deepEqual(noKey, { ok: true, db: true, configured: false });
  const noCodes = await body(await setup({ env: { ACCESS_CODES: '' } }).h.health());
  assert.deepEqual(noCodes, { ok: true, db: true, configured: false });
});

test('content: guides, contacts, sources, search terms and slang in display order', async () => {
  const { h } = setup();
  const res = await h.content();
  assert.equal(res.status, 200);
  const b = await body(res);
  assert.deepEqual(Object.keys(b), ['categories', 'guides', 'contacts', 'sources', 'search_terms', 'slang_words']);
  assert.equal(b.categories[0].name_ko, '입국');
  assert.equal(b.guides[0].id, 'arrival.documents');
  assert.ok(Array.isArray(b.guides[0].source_ids));
  assert.ok(b.search_terms.every((t) => Array.isArray(t) && t.length));
  assert.ok(b.slang_words.length > 0 && b.slang_words[0].word);
});

test('content: contact details come back as top-level keys; unconfirmed stays null', async () => {
  const { h } = setup();
  const b = await body(await h.content());
  const kangnam = b.contacts.find((c) => c.id === 'place.kangnam');
  assert.equal(kangnam.postal_code, '16979');
  assert.equal(kangnam.foreign_language_support, null);
  assert.equal('details' in kangnam, false);
  const bank = b.guides.find((g) => g.id === 'daily.bank');
  assert.ok(Array.isArray(bank.steps_ko) && bank.steps_ko.length > 0);
  assert.equal('details' in bank, false);
});

test('content: no DATABASE_URL → 503, DB down → 503', async () => {
  const off = createHandlers({ getSql: () => null, fetch, env: {} });
  assert.equal((await off.content()).status, 503);
  const { h } = setup({ db: { failing: true } });
  const res = await h.content();
  assert.equal(res.status, 503);
  assert.equal((await body(res)).error.code, 'db_unavailable');
});
