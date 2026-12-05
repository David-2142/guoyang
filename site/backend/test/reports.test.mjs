import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeReports, validateReport } from '../lib/reports.js';
import { brandRowsFromSeed, itemRowsFromSeed, referenceOf } from '../lib/items.js';
import { seed } from './fakes.mjs';

test('validateReport accepts boundaries and trims optional text', () => {
  assert.deepEqual(validateReport({ itemId: 'gimbap', priceKrw: 100 }), {
    ok: true,
    value: { itemId: 'gimbap', priceKrw: 100, shopName: null, area: null },
  });
  const v = validateReport({ itemId: 'gimbap', priceKrw: 500000, shopName: '  김밥천국 ', area: '' });
  assert.equal(v.value.shopName, '김밥천국');
  assert.equal(v.value.area, null);
  assert.equal(validateReport({ itemId: 'gimbap', priceKrw: 5000, shopName: '가'.repeat(40) }).ok, true);
});

test('validateReport rejects bad values', () => {
  const bad = [
    {},
    { itemId: 'Gimbap!', priceKrw: 5000 },
    { itemId: 'gimbap', priceKrw: 99 },
    { itemId: 'gimbap', priceKrw: 500001 },
    { itemId: 'gimbap', priceKrw: 4500.5 },
    { itemId: 'gimbap', priceKrw: '4500' },
    { itemId: 'gimbap', priceKrw: 4500, shopName: '가'.repeat(41) },
    { itemId: 'gimbap', priceKrw: 4500, area: 'x'.repeat(21) },
    { itemId: 'gimbap', priceKrw: 4500, area: 5 },
  ];
  for (const b of bad) assert.equal(validateReport(b).ok, false, JSON.stringify(b));
});

test('summarizeReports hides stats under 3 reports', () => {
  assert.deepEqual(summarizeReports(undefined), { count: 0 });
  assert.deepEqual(summarizeReports({ count: 2, median: 5000, min: 4000, max: 6000 }), { count: 2 });
  assert.deepEqual(summarizeReports({ count: '3', median: '5000', min: 4000, max: 6000 }), {
    count: 3,
    median: 5000,
    min: 4000,
    max: 6000,
  });
});

test('seed data: every item is backed by a public source (SC-007)', () => {
  const rows = itemRowsFromSeed(seed);
  assert.ok(rows.length >= 20, `only ${rows.length} items`);
  for (const r of rows) {
    assert.ok(r.official || r.local_samples.length || r.brand_prices.length, `${r.id} has no source`);
    assert.ok(r.ref_min > 0 && r.ref_max >= r.ref_min, r.id);
    assert.equal(r.retrieved_on, '2026-12-04');
  }
  assert.equal(rows.filter((r) => r.official).length, 8); // 참가격 8 menus
  assert.equal(rows.reduce((n, r) => n + r.local_samples.length, 0) >= 40, true);
  assert.ok(seed.sources.official.url.startsWith('https://www.price.go.kr/'));
});

test('reference range and comparability rules', () => {
  assert.deepEqual(referenceOf({ id: 'a', official: { gyeonggi: 9000 }, local: [{ price: 7000 }] }), {
    refMin: 7000,
    refMax: 9000,
    comparable: true,
  });
  assert.deepEqual(referenceOf({ id: 'b', official: null, local: [{ price: 8000 }, { price: 9000 }] }), {
    refMin: 8000,
    refMax: 9000,
    comparable: false,
  });
  assert.equal(referenceOf({ id: 'c', local: [{ shop: 'A', price: 1 }, { shop: 'B', price: 2 }, { shop: 'C', price: 3 }] }).comparable, true);
  // Same shop twice counts once.
  assert.equal(referenceOf({ id: 'e', local: [{ shop: 'A', price: 1 }, { shop: 'A', price: 2 }, { shop: 'B', price: 3 }] }).comparable, false);
  assert.throws(() => referenceOf({ id: 'd', official: null, local: [] }));
});

test('seed: web-collected shop prices need their own https page and a date', () => {
  const base = { ...seed.items.find((i) => i.id === 'bibimbap') };
  const withSample = (s) => ({ ...seed, items: [{ ...base, local: [{ shop: 'A', dong: '구갈동', menu: '비빔밥', price: 9000, ...s }] }] });
  assert.doesNotThrow(() => itemRowsFromSeed(withSample({ source: 'web', url: 'https://example.com/a', date: '2026-05-12' })));
  assert.doesNotThrow(() => itemRowsFromSeed(withSample({ source: 'web', url: 'https://example.com/a', date: '2026-05' })));
  assert.throws(() => itemRowsFromSeed(withSample({ source: 'web', url: 'https://example.com/a' })));
  assert.throws(() => itemRowsFromSeed(withSample({ source: 'web', date: '2026-05-12' })));
  assert.throws(() => itemRowsFromSeed(withSample({ source: 'blog', url: 'https://example.com/a', date: '2026-05-12' })));
});

test('franchise items: brand prices join the range but turn off generic comparison', () => {
  const item = {
    id: 'americano',
    local: [{ price: 1500 }, { price: 2000 }, { price: 2500 }, { price: 2900 }],
    brand: [{ brand: 'x', menu: 'A', price: 4700 }],
  };
  assert.deepEqual(referenceOf(item), { refMin: 1500, refMax: 4700, comparable: false });
  // An item backed only by brand prices is valid.
  assert.deepEqual(referenceOf({ id: 'chicken', brand: [{ brand: 'y', menu: 'F', price: 20000 }] }), {
    refMin: 20000,
    refMax: 20000,
    comparable: false,
  });
});

test('seed brands: every brand price points to a brand with an https source', () => {
  const brands = brandRowsFromSeed(seed);
  const ids = new Set(brands.map((b) => b.id));
  for (const b of brands) assert.ok(b.url.startsWith('https://') && b.as_of, b.id);
  for (const r of itemRowsFromSeed(seed)) {
    for (const p of r.brand_prices) assert.ok(ids.has(p.brand), `${r.id}/${p.brand}`);
    if (r.brand_prices.length) assert.equal(r.comparable, false, r.id);
  }
  const bad = { ...seed, items: [{ ...seed.items[0], brand: [{ brand: 'nobrand', menu: 'x', price: 1000 }] }] };
  assert.throws(() => itemRowsFromSeed(bad));
  // Coffee is a franchise item without verified brand prices: never judged against the cheap local range.
  const byId = Object.fromEntries(itemRowsFromSeed(seed).map((r) => [r.id, r]));
  for (const id of ['americano', 'cafe_latte']) {
    assert.equal(byId[id].franchise, true, id);
    assert.equal(byId[id].comparable, false, id);
  }
  assert.equal(referenceOf({ id: 'x', franchise: true, local: [{ shop: 'A', price: 1 }, { shop: 'B', price: 2 }, { shop: 'C', price: 3 }] }).comparable, false);
});
