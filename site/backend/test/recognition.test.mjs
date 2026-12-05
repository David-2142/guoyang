import test from 'node:test';
import assert from 'node:assert/strict';
import { UpstreamError, buildRequestBody, normalizeResult, recognizeImage } from '../lib/recognition.js';
import { createFakeOpenAI, gimbapSingle, seed } from './fakes.mjs';

const ids = ['gimbap', 'tteokbokki', 'bibimbap', 'americano'];
const menu = seed.items.map((i) => ({ id: i.id, nameEn: i.nameEn, nameKo: i.nameKo, unitEn: i.unitEn }));

test('single: drops unknown ids, keeps best duplicate, clamps, sorts, max 3', () => {
  const r = normalizeResult(
    {
      kind: 'single',
      candidates: [
        { itemId: 'pizza', confidence: 0.99 },
        { itemId: 'tteokbokki', confidence: 0.2 },
        { itemId: 'gimbap', confidence: 1.4 },
        { itemId: 'gimbap', confidence: 0.1 },
        { itemId: 'bibimbap', confidence: 0.5 },
        { itemId: 'americano', confidence: -1 },
        { itemId: 'americano', confidence: 'x' },
      ],
      dishNameEn: null,
      menuLines: [],
    },
    ids,
  );
  assert.deepEqual(r, {
    kind: 'single',
    candidates: [
      { itemId: 'gimbap', confidence: 1 },
      { itemId: 'bibimbap', confidence: 0.5 },
      { itemId: 'tteokbokki', confidence: 0.2 },
    ],
    brand: null,
  });
});

test('brand: only known brand ids are kept, on single and menu results', () => {
  const brands = ['starbucks', 'mega'];
  const single = (brand) =>
    normalizeResult({ kind: 'single', brand, candidates: [{ itemId: 'americano', confidence: 0.9 }], dishNameEn: null, menuLines: [] }, ids, brands);
  assert.equal(single('starbucks').brand, 'starbucks');
  assert.equal(single('dunkin').brand, null);
  assert.equal(single(null).brand, null);
  assert.equal(single(undefined).brand, null);
  const m = normalizeResult(
    { kind: 'menu', brand: 'mega', candidates: [], dishNameEn: null, menuLines: [{ textKo: '아메리카노', nameEn: 'Americano', itemId: 'americano', priceKrw: 2000, unitMatches: true }] },
    ids,
    brands,
  );
  assert.equal(m.brand, 'mega');
  // Brand is not attached to results that carry no price comparison.
  assert.deepEqual(normalizeResult({ kind: 'not_food', brand: 'mega' }, ids, brands), { kind: 'not_food' });
});

test('request body lists brands and asks for visible evidence only', () => {
  const body = buildRequestBody(menu, 'QUJD', [{ id: 'starbucks', nameEn: 'Starbucks', nameKo: '스타벅스', kind: 'cafe' }]);
  const prompt = body.messages[0].content;
  assert.ok(prompt.includes('starbucks: Starbucks / 스타벅스'));
  assert.ok(prompt.includes('Never guess a brand'));
  assert.deepEqual(body.response_format.json_schema.schema.properties.brand, { type: ['string', 'null'] });
  assert.ok(body.response_format.json_schema.schema.required.includes('brand'));
});

test('single with no supported candidate becomes unsupported', () => {
  const r = normalizeResult({ kind: 'single', candidates: [{ itemId: 'pizza', confidence: 0.9 }], dishNameEn: ' Pizza ', menuLines: [] }, ids);
  assert.deepEqual(r, { kind: 'unsupported', dishNameEn: 'Pizza' });
});

test('menu: unknown id → null, non-positive price → null, unit flag kept', () => {
  const r = normalizeResult(
    {
      kind: 'menu',
      candidates: [],
      dishNameEn: null,
      menuLines: [
        { textKo: '김밥', nameEn: 'Gimbap', itemId: 'gimbap', priceKrw: 4500, unitMatches: true },
        { textKo: '라면', nameEn: 'Ramen', itemId: 'nope', priceKrw: 0, unitMatches: true },
        { textKo: '떡볶이 2인분', nameEn: 'Tteokbokki x2', itemId: 'tteokbokki', priceKrw: null, unitMatches: false },
      ],
    },
    ids,
  );
  assert.equal(r.kind, 'menu');
  assert.deepEqual(r.lines[1], { textKo: '라면', nameEn: 'Ramen', itemId: null, priceKrw: null, unitMatches: true });
  assert.equal(r.lines[2].unitMatches, false);
});

test('other kinds and bad shapes', () => {
  assert.deepEqual(normalizeResult({ kind: 'not_food' }, ids), { kind: 'not_food' });
  assert.deepEqual(normalizeResult({ kind: 'unreadable' }, ids), { kind: 'unreadable' });
  assert.deepEqual(normalizeResult({ kind: 'unsupported_food', dishNameEn: '' }, ids), { kind: 'unsupported', dishNameEn: null });
  assert.throws(() => normalizeResult({ kind: 'mystery' }, ids));
  assert.throws(() => normalizeResult({ kind: 'single' }, ids));
  assert.throws(() => normalizeResult({ kind: 'menu', menuLines: [{ textKo: 'x' }] }, ids));
});

test('request body: strict schema, model, all menu ids, image as data URL', () => {
  const body = buildRequestBody(menu, 'QUJD');
  assert.equal(body.model, 'gpt-4.1-mini');
  assert.equal(body.response_format.json_schema.strict, true);
  for (const i of menu) assert.ok(body.messages[0].content.includes(i.id));
  assert.equal(body.messages[1].content[1].image_url.url, 'data:image/jpeg;base64,QUJD');
});

test('recognizeImage: success sends the key and returns a normalized result', async () => {
  const ai = createFakeOpenAI({ content: gimbapSingle });
  const r = await recognizeImage({ fetch: ai.fetch, apiKey: 'sk-test', items: menu, imageBase64: 'QUJD' });
  assert.equal(r.kind, 'single');
  assert.equal(ai.calls[0].init.headers.Authorization, 'Bearer sk-test');
});

test('recognizeImage: HTTP error, bad content and network error → UpstreamError(error)', async () => {
  for (const b of [{ status: 500 }, { status: 401 }, { content: 'not json' }, { throws: new TypeError('fetch failed') }]) {
    const ai = createFakeOpenAI(b);
    await assert.rejects(
      recognizeImage({ fetch: ai.fetch, apiKey: 'k', items: menu, imageBase64: 'QUJD' }),
      (e) => e instanceof UpstreamError && e.kind === 'error',
    );
  }
});

test('recognizeImage: timeout → UpstreamError(timeout)', async () => {
  const ai = createFakeOpenAI({ hang: true });
  await assert.rejects(
    recognizeImage({ fetch: ai.fetch, apiKey: 'k', items: menu, imageBase64: 'QUJD', timeoutMs: 20 }),
    (e) => e instanceof UpstreamError && e.kind === 'timeout',
  );
});
