// Menu items and their reference prices (FR-007).
//
// Every price comes from a public source in db/items.json:
//   official — 한국소비자원 참가격 regional averages (경기·서울·16 시·도 범위)
//   local    — 행정안전부 착한가격업소 menu prices near Kangnam Univ. (용인시 기흥구)
//   brand    — franchise standard prices from each brand's official menu (seed.brands)
// Reference range ("강남대 주변 참고 가격") = min..max of local prices, the 경기 average and brand prices.
// Comparison (낮음/범위 안/높음) is offered only with an official average or 3+ local shops.
// Franchise items (any brand price) are never compared against that mixed range: prices differ by
// brand, so the app compares with the recognized brand's standard price, or not at all.

import { summarizeReports } from './reports.js';

export const MIN_LOCAL_FOR_COMPARISON = 3;
const CATEGORIES = new Set(['snack', 'korean', 'chinese', 'western', 'drink']);
const BRAND_KINDS = new Set(['cafe', 'chicken']);
const BRAND_ID_RE = /^[a-z0-9_]{1,40}$/;

/** Reference range and whether comparison is meaningful, from an item's sources. */
export function referenceOf(item) {
  const brand = item.brand || [];
  const franchise = Boolean(item.franchise) || brand.length > 0;
  const values = (item.local || []).map((s) => s.price);
  if (item.official) values.push(item.official.gyeonggi);
  for (const b of brand) values.push(b.price);
  if (!values.length) throw new Error(`no price source: ${item.id}`);
  // Count distinct shops, not samples: one shop listing two variants (새우·소고기볶음밥) is one shop.
  const shops = new Set((item.local || []).map((s) => s.shop)).size;
  return {
    refMin: Math.min(...values),
    refMax: Math.max(...values),
    comparable: !franchise && (Boolean(item.official) || shops >= MIN_LOCAL_FOR_COMPARISON),
  };
}

/** Validates seed.brands and returns table rows. */
export function brandRowsFromSeed(seed) {
  return Object.entries(seed.brands || {}).map(([id, b]) => {
    if (!BRAND_ID_RE.test(id)) throw new Error(`bad brand id: ${id}`);
    if (!BRAND_KINDS.has(b.kind)) throw new Error(`bad brand kind: ${id}`);
    if (!b.nameKo || !b.nameEn || !/^https:\/\//.test(b.url || '') || !b.asOf) throw new Error(`bad brand source: ${id}`);
    if (!['list', 'recommended'].includes(b.priceType)) throw new Error(`bad brand priceType: ${id}`);
    return {
      id,
      name_ko: b.nameKo,
      name_en: b.nameEn,
      kind: b.kind,
      price_type: b.priceType,
      url: b.url,
      source_type: b.sourceType || 'official',
      as_of: b.asOf,
      note: b.note || '',
    };
  });
}

/** Turns db/items.json into table rows, validating the seed. */
export function itemRowsFromSeed(seed) {
  const seen = new Set();
  const brandIds = new Set(Object.keys(seed.brands || {}));
  return seed.items.map((i) => {
    if (!/^[a-z0-9_]+$/.test(i.id) || seen.has(i.id)) throw new Error(`bad or duplicate id: ${i.id}`);
    seen.add(i.id);
    if (!CATEGORIES.has(i.category)) throw new Error(`bad category: ${i.id}`);
    for (const s of i.local || []) {
      if (!s.shop || !s.dong || !s.menu || !(Number.isInteger(s.price) && s.price > 0)) {
        throw new Error(`bad local sample: ${i.id}`);
      }
      // Web-collected shop prices (source "web") must carry their own page and a dated record.
      if (s.source === 'web' && !(/^https:\/\//.test(s.url || '') && /^\d{4}-\d{2}(-\d{2})?$/.test(s.date || ''))) {
        throw new Error(`web sample needs url and date: ${i.id}/${s.shop}`);
      }
      if (s.source !== undefined && s.source !== 'web') throw new Error(`bad sample source: ${i.id}/${s.shop}`);
    }
    const o = i.official;
    if (o && !(o.gyeonggi > 0 && o.seoul > 0 && o.regionMin > 0 && o.regionMax >= o.regionMin)) {
      throw new Error(`bad official stats: ${i.id}`);
    }
    const seenBrand = new Set();
    for (const b of i.brand || []) {
      if (!brandIds.has(b.brand) || seenBrand.has(b.brand) || !b.menu || !(Number.isInteger(b.price) && b.price > 0)) {
        throw new Error(`bad brand price: ${i.id}/${b.brand}`);
      }
      seenBrand.add(b.brand);
    }
    const ref = referenceOf(i);
    return {
      id: i.id,
      name_en: i.nameEn,
      name_ko: i.nameKo,
      category: i.category,
      unit_en: i.unitEn,
      unit_ko: i.unitKo,
      ref_min: ref.refMin,
      ref_max: ref.refMax,
      comparable: ref.comparable,
      franchise: Boolean(i.franchise) || (i.brand || []).length > 0,
      official: o || null,
      local_samples: i.local || [],
      brand_prices: (i.brand || []).map(({ brand, menu, size, price }) => ({ brand, menu, size: size || null, price })),
      retrieved_on: seed.retrievedOn,
    };
  });
}

export function sourceRowsFromSeed(seed) {
  return Object.entries(seed.sources).map(([id, s]) => ({
    id,
    title: s.title,
    title_en: s.titleEn,
    url: s.url,
    as_of: s.asOf,
    note: s.note,
  }));
}

const asJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

export function rowToItem(r) {
  return {
    id: r.id,
    nameEn: r.name_en,
    nameKo: r.name_ko,
    category: r.category,
    unitEn: r.unit_en,
    unitKo: r.unit_ko,
    refMin: Number(r.ref_min),
    refMax: Number(r.ref_max),
    comparable: Boolean(r.comparable),
    franchise: Boolean(r.franchise),
    official: r.official ? asJson(r.official) : null,
    local: asJson(r.local_samples) || [],
    brand: asJson(r.brand_prices) || [],
    retrievedOn: r.retrieved_on,
    reports: summarizeReports(r),
  };
}

/** All items with their 90-day report summaries, plus the price sources. */
export async function loadItems(sql) {
  const rows = await sql`
    SELECT i.id, i.name_en, i.name_ko, i.category, i.unit_en, i.unit_ko, i.ref_min, i.ref_max,
           i.comparable, i.franchise, i.official, i.local_samples, i.brand_prices,
           to_char(i.retrieved_on, 'YYYY-MM-DD') AS retrieved_on,
           r.count, r.median, r.min, r.max
    FROM items i
    LEFT JOIN (
      SELECT item_id, count(*)::int AS count,
             round(percentile_cont(0.5) WITHIN GROUP (ORDER BY price_krw))::int AS median,
             min(price_krw) AS min, max(price_krw) AS max
      FROM price_reports
      WHERE created_at > now() - interval '90 days'
      GROUP BY item_id
    ) r ON r.item_id = i.id
    ORDER BY i.category, i.name_en`;
  const sources = await sql`SELECT id, title, title_en, url, as_of, note FROM price_sources ORDER BY id`;
  const brands = await sql`SELECT id, name_ko, name_en, kind, price_type, url, source_type, as_of, note FROM brands ORDER BY id`;
  return {
    items: rows.map(rowToItem),
    sources: Object.fromEntries(
      sources.map((s) => [s.id, { title: s.title, titleEn: s.title_en, url: s.url, asOf: s.as_of, note: s.note }]),
    ),
    brands: Object.fromEntries(
      brands.map((b) => [
        b.id,
        {
          nameKo: b.name_ko,
          nameEn: b.name_en,
          kind: b.kind,
          priceType: b.price_type,
          url: b.url,
          sourceType: b.source_type,
          asOf: b.as_of,
          note: b.note,
        },
      ]),
    ),
  };
}

/** Minimal item list for the recognition prompt. */
export async function loadItemIndex(sql) {
  const rows = await sql`SELECT id, name_en, name_ko, unit_en FROM items ORDER BY id`;
  return rows.map((r) => ({ id: r.id, nameEn: r.name_en, nameKo: r.name_ko, unitEn: r.unit_en }));
}

/** Brand list for the recognition prompt. */
export async function loadBrandIndex(sql) {
  const rows = await sql`SELECT id, name_ko, name_en, kind FROM brands ORDER BY id`;
  return rows.map((r) => ({ id: r.id, nameKo: r.name_ko, nameEn: r.name_en, kind: r.kind }));
}

export async function itemExists(sql, id) {
  const rows = await sql`SELECT 1 AS ok FROM items WHERE id = ${id}`;
  return rows.length > 0;
}
